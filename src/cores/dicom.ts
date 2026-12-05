import dicomParser from 'dicom-parser';

type Vector3 = [number, number, number]

export interface DicomSlice {
    file: File;
    studyInstanceUID: string;
    seriesInstanceUID: string;
    frameOfReferenceUID: string;
    sopInstanceUID: string;
    acquisitionNumber: number;
    temporalPositionIdentifier: string;
    imageOrientationPatient: number[];
    imagePositionPatient: Vector3;
    rows: number;
    columns: number;
    pixelSpacing: number[];
}

export const parseDicomFile = async (file: File): Promise<DicomSlice> => {
    const buffer = await file.arrayBuffer();
    const dataSet = dicomParser.parseDicom(new Uint8Array(buffer), { untilTag: 'x7fe00010' });
    const readNumbers = (tag: string): number[] => {
        return (dataSet.string(tag) ?? '').split('\\').filter(value => value.trim() !== '').map(Number);
    }
    const acquisitionNumber = dataSet.string('x00200012')?.trim();
    const orientation = readNumbers('x00200037');
    const position = readNumbers('x00200032');

    if (orientation.length !== 6 || position.length !== 3 || ![...orientation, ...position].every(Number.isFinite)) {
        throw new Error(`Invalid geometry: ${file.name}`)
    }

    return {
        file,
        studyInstanceUID: dataSet.string('x0020000d') ?? '',
        seriesInstanceUID: dataSet.string('x0020000e') ?? '',
        frameOfReferenceUID: dataSet.string('x00200052') ?? '',
        sopInstanceUID: dataSet.string('x00080018') ?? '',
        acquisitionNumber: acquisitionNumber ? Number(acquisitionNumber) : NaN,
        temporalPositionIdentifier: dataSet.string('x00200100') ?? '',
        imageOrientationPatient: orientation,
        imagePositionPatient: position as Vector3,
        rows: dataSet.uint16('x00280010') ?? 0,
        columns: dataSet.uint16('x00280011') ?? 0,
        pixelSpacing: readNumbers('x00280030'),
    };
}

const cross = (a: number[], b: number[]): Vector3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
]

const dot = (a: number[], b: number[]): number => {
    return a.reduce((sum, value, index) => sum + value * b[index], 0);
}


const getNormal = (orientation: number[]): Vector3 => {
    const normal = cross(orientation.slice(0, 3), orientation.slice(3, 6));
    const length = Math.hypot(...normal);

    if (length < 1e-6) {
        throw new Error('Invalid orientation')
    }

    return normal.map(value => value / length) as Vector3;
}

export const isAxial = (slice: DicomSlice): boolean => {
    const normal = getNormal(slice.imageOrientationPatient);
    return Math.abs(normal[2]) >= 0.99;
}

export const groupDicomSlices = (slices: DicomSlice[]): Map<string, DicomSlice[]> => {
    const groups = new Map<string, DicomSlice[]>();
    for (const slice of slices) {
        if (!isAxial(slice)) continue;

        if (!slice.studyInstanceUID || !slice.seriesInstanceUID || !slice.frameOfReferenceUID || !Number.isFinite(slice.acquisitionNumber)) {
            continue;
        }

        const key = [
            slice.studyInstanceUID,
            slice.seriesInstanceUID,
            slice.frameOfReferenceUID,
            slice.acquisitionNumber,
            slice.temporalPositionIdentifier
        ].join('|');

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key)!.push(slice);
    }

    return groups;
}

export const extractSpatialSlices = (slices: DicomSlice[]): DicomSlice[] => {
    if (!slices.length) return [];

    const reference = slices[0];
    const normal = getNormal(reference.imageOrientationPatient);
    const tolerance = 0.001;

    // 동일한 방향 및 영상 규격 확인
    for (const slice of slices) {
        const sameOrientation = slice.imageOrientationPatient.every((value, index) => {
            return Math.abs(value - reference.imageOrientationPatient[index]) < tolerance;
        });
        const samePixelSlice = slice.pixelSpacing.every((value, index) => {
            return Math.abs(value - reference.pixelSpacing[index]) < tolerance;
        });
        const samePixelSpacing = slice.pixelSpacing.length === 2 && reference.pixelSpacing.length === 2 && samePixelSlice;

        if (!sameOrientation || !samePixelSpacing || slice.rows !== reference.rows || slice.columns !== reference.columns) {
            throw new Error('Inconsistent slice geometry');
        }
    }

    // 동일 SOPInstanceUID 중복 제거
    const seen = new Set<string>();
    const uniqueInstances = slices.filter(slice => {
        if (!slice.sopInstanceUID) {
            throw new Error('Missing SOPInstanceUID');
        }

        if (seen.has(slice.sopInstanceUID)) {
            return false;
        }

        seen.add(slice.sopInstanceUID);
        return true;
    })

    // 공간적 위치 계산 및 정렬
    const sorted = uniqueInstances.map(slice => ({ slice, position: dot(slice.imagePositionPatient, normal) }))
        .sort((a, b) => a.position - b.position);
    const result: DicomSlice[] = [];

    let previousPosition: number | undefined;
    for (const item of sorted) {
        if (previousPosition !== undefined && Math.abs(item.position - previousPosition) < tolerance) {
            throw new Error('Different instances at the same slice position');
        }

        result.push(item.slice);
        previousPosition = item.position;
    }

    return result;
}

export const validateSliceSpacing = (slices: DicomSlice[]): number => {
    if (slices.length < 2) {
        throw new Error('Insufficient slices');
    }

    const normal = getNormal(slices[0].imageOrientationPatient);
    const positions = slices.map(slice => {
        return dot(slice.imagePositionPatient, normal);
    });
    const distances = positions.slice(1).map((position, index) => {
        return Math.abs(position - positions[index]);
    });
    const sortedDistances = [...distances].sort((a, b) => a - b);
    const spacing = sortedDistances[Math.floor(sortedDistances.length / 2)];
    const tolerance = Math.max(0.01, spacing * 0.05);
    const valid = spacing > 0 && distances.every(distance => {
        return Math.abs(distance - spacing) <= tolerance;
    });

    if (!valid) {
        throw new Error('Irregular slice spacing');
    }

    return spacing;
}

export const extractAxialSlices = async (files: File[], acquisitionNumber?: number): Promise<DicomSlice[]> => {
    const slices: DicomSlice[] = [];
    // 전체 파일 동시 로딩에 따른 메모리 부하 방지
    const batchSize = 32;

    for (let index = 0; index < files.length; index += batchSize) {
        const batch = files.slice(index, index + batchSize);
        const parsed = await Promise.all(batch.map(parseDicomFile));
        slices.push(...parsed);
    }

    // 촬영 그룹 분리
    const groups = groupDicomSlices(slices);
    const candidates = [...groups.values()]
        .filter(group => {
            return acquisitionNumber === undefined || group[0].acquisitionNumber === acquisitionNumber;
        })
        .sort((a, b) => {
            return a[0].acquisitionNumber - b[0].acquisitionNumber;
        });

    console.table(
        [...groups.values()].map(group => ({
            acquisitionNumber:
            group[0].acquisitionNumber,
            seriesInstanceUID:
            group[0].seriesInstanceUID,
            fileCount: group.length
        }))
    );

    // 유효한 볼륨 그룹 선택
    for (const group of candidates) {
        try {
            const axialSlices = extractSpatialSlices(group);
            const spacing = validateSliceSpacing(axialSlices);

            console.log({
                acquisitionNumber:
                group[0].acquisitionNumber,
                originalFileCount: group.length,
                validSliceCount: axialSlices.length,
                rows: axialSlices[0].rows,
                columns: axialSlices[0].columns,
                sliceSpacing: spacing
            });

            return axialSlices;
        } catch (error) {
            console.warn('Invalid volume group', error);
        }
    }

    throw new Error('No valid axial volume found');
}
