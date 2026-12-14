import { type ChangeEvent, useState, useEffect, useRef } from 'react'
import { RenderingEngine } from '@cornerstonejs/core'
import { Enums, Types, ToolGroupManager, PanTool, ZoomTool, TrackballRotateTool } from '@cornerstonejs/tools'
import { Axial, Coronal, Sagittal, Volume3d } from '@/components'
import { setupCornerstone } from '@/cores/setup'
import { dot, getNormal, isAxial } from '@/cores/dicom'
import type { DicomSlice, Vector3 } from '@/types/dicom'

export default function MPR() {
    const dicomLoaderRef = useRef<any>(null)
    const renderingEngineRef = useRef<RenderingEngine | null>(null)
    const [cs, setCs] = useState<any>(null)
    const [ct, setCt] = useState<any>(null)
    const [renderingEngine, setRenderingEngine] = useState<RenderingEngine | null>(null)
    const [mprToolGroup, setMprToolGroup] = useState<Types.IToolGroup | null>(null)
    const [volumeToolGroup, setVolumeToolGroup] = useState<Types.IToolGroup | null>(null)
    const [imageIds, setImageIds] = useState<string[]>([])
    const [volumeId, setVolumeId] = useState<string | null>(null)

    const addNewTool = (newToolGroup:  Types.IToolGroup, toolName: any) => {
        if (!newToolGroup.hasTool(toolName)) {
            newToolGroup.addTool(toolName)
        }
    }


    const onChange = async (e: ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files
        if (files && cs && dicomLoaderRef.current) {
            const dicomParser = await import('dicom-parser')
            const groups = new Map<string, DicomSlice[]>()
            const tolerance = 0.001
            const batchSize = 8
            const fileList = Array.from(files)
            console.time('DICOM Parsing')
            for (let i = 0; i < fileList.length; i += batchSize) {
                const batch = fileList.slice(i, i + batchSize)
                await Promise.all(
                    batch.map(async file => {
                        try {
                            const byteArray = new Uint8Array(await file.arrayBuffer())
                            const dataSet = dicomParser.parseDicom(byteArray, { untilTag: 'x7fe00010' })
                            const readNumbers = (tag: string) => {
                                return (dataSet.string(tag) ?? '').split('\\').filter(v => v.trim() !== '').map(Number)
                            }

                            const studyUID = dataSet.string('x0020000d') ?? ''
                            const seriesUID = dataSet.string('x0020000e') ?? ''
                            const frameOfReferenceUID = dataSet.string('x00200052') ?? ''
                            const sopInstanceUID = dataSet.string('x00080018') ?? ''
                            const acquisitionNumber = dataSet.intString('x00200012')
                            const temporalPositionIdentifier = dataSet.string('x00200100') ?? ''
                            const orientation = readNumbers('x00200037')
                            const position = readNumbers('x00200032')
                            const rows = dataSet.uint16('x00280010') ?? 0
                            const columns = dataSet.uint16('x00280011') ?? 0
                            const pixelSpacing = readNumbers('x00280030')
                            const numberOfFrames = dataSet.intString('x00280008') ?? 1
                            if (
                                !studyUID ||
                                !seriesUID ||
                                !frameOfReferenceUID ||
                                !sopInstanceUID ||
                                acquisitionNumber === undefined ||
                                !Number.isFinite(acquisitionNumber) ||
                                orientation.length !== 6 ||
                                position.length !== 3 ||
                                pixelSpacing.length !== 2 ||
                                rows <= 0 ||
                                columns <= 0 ||
                                numberOfFrames !== 1 ||
                                ![
                                    ...orientation,
                                    ...position,
                                    ...pixelSpacing
                                ].every(Number.isFinite) ||
                                pixelSpacing.some(v => v <= 0)
                            ) {
                                return
                            }

                            const slice: DicomSlice = {
                                file,
                                studyInstanceUID: studyUID,
                                seriesInstanceUID: seriesUID,
                                frameOfReferenceUID,
                                sopInstanceUID,
                                acquisitionNumber,
                                temporalPositionIdentifier,
                                imageOrientationPatient: orientation,
                                imagePositionPatient: position as Vector3,
                                rows,
                                columns,
                                pixelSpacing
                            }

                            if (!isAxial(slice)) return

                            const key = [studyUID, seriesUID, frameOfReferenceUID, acquisitionNumber, temporalPositionIdentifier].join('|')
                            return { key, slice }
                        } catch (error) {
                            console.warn('DICOM parsing failed', file.name, error)
                        }
                    })
                ).then(results => {
                    for (const result of results) {
                        if (!result) continue

                        const { key, slice } = result
                        if (!groups.has(key)) {
                            groups.set(key, [])
                        }

                        groups.get(key)!.push(slice)
                    }
                })
            }

            console.timeEnd('DICOM Parsing')
            console.time('Volume Selection')

            const candidates = [...groups.values()].sort((a, b) => {
                return a[0].acquisitionNumber - b[0].acquisitionNumber
            })

            console.table(
                candidates.map(group => ({
                    acquisitionNumber: group[0].acquisitionNumber,
                    seriesUID: group[0].seriesInstanceUID,
                    fileCount: group.length
                }))
            )

            for (const group of candidates) {
                if (group.length < 2) continue

                const reference = group[0]
                const normal = getNormal(reference.imageOrientationPatient)
                const validGeometry = group.every(image =>
                    image.imageOrientationPatient.every(
                        (value, index) => Math.abs(value - reference.imageOrientationPatient[index]) < tolerance
                    ) &&
                    image.rows === reference.rows &&
                    image.columns === reference.columns &&
                    image.pixelSpacing.every((value, index) => Math.abs(value - reference.pixelSpacing[index]) < tolerance)
                )

                if (!validGeometry) continue

                const uniqueImages = [
                    ...new Map(group.map(image => [image.sopInstanceUID, image])).values()
                ]

                const sorted = uniqueImages.map(image => ({
                        image,
                        slicePosition: dot(image.imagePositionPatient, normal)
                    }))
                    .sort((a, b) => {
                        return a.slicePosition - b.slicePosition
                    })

                const distances = sorted.slice(1).map((item, index) => {
                    return (item.slicePosition - sorted[index].slicePosition)
                })

                if (!distances.length || distances.some(distance => distance < tolerance)) {
                    continue
                }

                const sortedDistances = [...distances].sort((a, b) => a - b)
                const spacing = sortedDistances[Math.floor(sortedDistances.length / 2)]
                const spacingTolerance = Math.max(0.01, spacing * 0.05)
                const validSpacing = distances.every(distance => Math.abs(distance - spacing) <= spacingTolerance)

                if (!validSpacing) continue

                const imageIds = sorted.map(({ image }) =>
                    dicomLoaderRef.current.wadouri.fileManager.add(image.file)
                )

                console.log('Selected AXIAL Volume', {
                    totalFileCount: files.length,
                    acquisitionNumber: reference.acquisitionNumber,
                    groupFileCount: group.length,
                    validSliceCount: imageIds.length,
                    dimensions: [
                        reference.columns,
                        reference.rows,
                        imageIds.length
                    ],
                    sliceSpacing: spacing
                })

                console.timeEnd('Volume Selection')

                setImageIds(imageIds)
                return
            }

            console.timeEnd('Volume Selection')
            console.error('No valid AXIAL volume found')

            setImageIds([])
        }
    }


    useEffect(() => {
        setVolumeId(null)

        if (!cs || !imageIds.length) return

        let cancelled = false

        const initializeVolume = async () => {
            const { imageLoader, volumeLoader } = cs

            console.time('Image Preloading')

            await Promise.all(
                imageIds.map(id => imageLoader.loadAndCacheImage(id))
            )

            console.timeEnd('Image Preloading')

            if (cancelled) return

            const id =
                `cornerstoneStreamingImageVolume:${crypto.randomUUID()}`

            console.time('Volume Creation')

            const volume = await volumeLoader.createAndCacheVolume(
                id,
                { imageIds }
            )

            console.timeEnd('Volume Creation')

            if (cancelled) return

            volume.load()

            console.log('Shared Volume Created', {
                volumeId: id,
                dimensions: volume.dimensions,
                imageCount: imageIds.length
            })

            setVolumeId(id)
        }

        void initializeVolume().catch(error => {
            console.error('Volume initialization failed', error)
        })

        return () => {
            cancelled = true
        }
    }, [cs, imageIds])

    useEffect(() => {
        let cancelled = false
        const mprToolGroupId = 'mprToolGroup'
        const volumeToolGroupId = 'volumeToolGroup'

        const initialize = async () => {
            const { cornerstone, cornerstoneTools, dicomImageLoader } = await setupCornerstone()

            if (cancelled) return

            const engine = new cornerstone.RenderingEngine('mpr-viewer-engine')
            dicomLoaderRef.current = dicomImageLoader
            renderingEngineRef.current = engine

            setCs(cornerstone)
            setCt(cornerstoneTools)
            setRenderingEngine(engine)

            const newMprToolGroup = ToolGroupManager.getToolGroup(mprToolGroupId) || ToolGroupManager.createToolGroup(mprToolGroupId)
            if (newMprToolGroup) {
                addNewTool(newMprToolGroup, PanTool.toolName)
                addNewTool(newMprToolGroup, ZoomTool.toolName)

                newMprToolGroup.setToolActive(PanTool.toolName, {
                    bindings: [
                        { mouseButton: Enums.MouseBindings.Primary }
                    ]
                })
                newMprToolGroup.setToolActive(ZoomTool.toolName, {
                    bindings: [
                        { mouseButton: Enums.MouseBindings.Secondary}
                    ]
                })

                setMprToolGroup(newMprToolGroup)
            }

            const newVolumeToolGroup= ToolGroupManager.getToolGroup(volumeToolGroupId) || ToolGroupManager.createToolGroup(volumeToolGroupId)
            if (newVolumeToolGroup) {
                addNewTool(newVolumeToolGroup, PanTool.toolName)
                addNewTool(newVolumeToolGroup, ZoomTool.toolName)
                addNewTool(newVolumeToolGroup, TrackballRotateTool.toolName)

                newVolumeToolGroup.setToolActive(TrackballRotateTool.toolName, {
                    bindings: [
                        { mouseButton: Enums.MouseBindings.Primary }
                    ]
                })
                newVolumeToolGroup.setToolActive(PanTool.toolName, {
                    bindings: [
                        { mouseButton: Enums.MouseBindings.Auxiliary }
                    ]
                })
                newVolumeToolGroup.setToolActive(ZoomTool.toolName, {
                    bindings: [
                        { mouseButton: Enums.MouseBindings.Secondary }
                    ]
                })

                setVolumeToolGroup(newVolumeToolGroup)
            }
        }

        void initialize().catch(error => {
            console.error('Cornerstone initialization failed', error)
        })

        return () => {
            cancelled = true

            ToolGroupManager.destroyToolGroup(mprToolGroupId)
            ToolGroupManager.destroyToolGroup(volumeToolGroupId)

            renderingEngineRef.current?.destroy()
            renderingEngineRef.current = null
        }
    }, [])

    return (
        <div>
            <div className="h-[4vh]">
                <input type="file" id="fileInput" multiple onChange={onChange} />
            </div>
            {(renderingEngine && mprToolGroup && volumeToolGroup) && (
                <>
                    <div className="w-full h-[48vh] flex">
                        <Axial
                            renderingEngine={renderingEngine}
                            toolGroup={mprToolGroup}
                            cornerstone={cs}
                            cornerstoneTools={ct}
                            imageIds={imageIds}
                        />
                        <Coronal
                            renderingEngine={renderingEngine}
                            toolGroup={mprToolGroup}
                            cornerstone={cs}
                            cornerstoneTools={ct}
                            imageIds={imageIds}
                            volumeId={volumeId}
                        />
                    </div>
                    <div className="w-full h-[48vh] flex">
                        <Sagittal
                            renderingEngine={renderingEngine}
                            toolGroup={mprToolGroup}
                            cornerstone={cs}
                            cornerstoneTools={ct}
                            imageIds={imageIds}
                            volumeId={volumeId}
                        />
                        <Volume3d
                            renderingEngine={renderingEngine}
                            toolGroup={volumeToolGroup}
                            cornerstone={cs}
                            viewportId="viewport-3d"
                            imageIds={imageIds}
                            volumeId={volumeId}
                        />
                    </div>
                </>
            )}
        </div>
    )
}
