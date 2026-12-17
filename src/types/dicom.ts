export type Vector3 = [number, number, number]

export type SliceAxis = 0 | 1 | 2

export interface DicomSlice {
    file: File
    studyInstanceUID: string
    seriesInstanceUID: string
    frameOfReferenceUID: string
    sopInstanceUID: string
    acquisitionNumber: number
    temporalPositionIdentifier: string
    imageOrientationPatient: number[]
    imagePositionPatient: Vector3
    rows: number
    columns: number
    pixelSpacing: number[]
}
