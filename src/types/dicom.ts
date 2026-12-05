export type Vector3 = [number, number, number]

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
