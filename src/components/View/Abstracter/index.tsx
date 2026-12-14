import { useEffect, useRef, useState } from 'react'
import { type Types as CoreTypes, RenderingEngine } from '@cornerstonejs/core'
import { type Types } from '@cornerstonejs/tools'
import { ImageStackPager } from '@/components'

interface Props {
    cornerstone: any
    cornerstoneTools: any
    renderingEngine: RenderingEngine
    toolGroup: Types.IToolGroup
    viewportId: string
    imageIds: string[]
    volumeId?: string | null
    currentImageStackIndex: number
    setCurrentImageStackIndex: (v: number) => void
}

export default function Abstracter({
    cornerstone,
    cornerstoneTools,
    renderingEngine,
    toolGroup,
    viewportId,
    imageIds,
    volumeId,
    currentImageStackIndex,
    setCurrentImageStackIndex,
}: Props) {
    const elementRef = useRef<HTMLDivElement>(null)
    const [totalImageStackCount, setTotalImageStackCount] = useState(0)

    useEffect(() => {
        if (cornerstone && cornerstoneTools) {
            const { Enums } = cornerstone
            if (viewportId.includes('axial')) {
                renderingEngine.enableElement({
                    viewportId,
                    type: Enums.ViewportType.STACK,
                    element: elementRef.current!,
                })
                renderingEngine.resize(true)
            } else {
                renderingEngine.enableElement({
                    viewportId,
                    type: Enums.ViewportType.ORTHOGRAPHIC,
                    element: elementRef.current!,
                })
                setTimeout(() => renderingEngine.resize(true), 0)
            }

            toolGroup.addViewport(viewportId, renderingEngine.id)
        }

        return () => {
            toolGroup.removeViewports(viewportId, renderingEngine.id)
        }
    }, [cornerstone, cornerstoneTools]);

    useEffect(() => {
        (async () => {
            if (cornerstone && renderingEngine && imageIds.length) {
                let viewport
                const isAxial = viewportId.includes('axial')
                if (isAxial) {
                    viewport = renderingEngine.getViewport(viewportId) as CoreTypes.IStackViewport
                    await viewport.setStack(imageIds)
                } else {
                    if (!volumeId) return

                    const { Enums } = cornerstone
                    viewport = renderingEngine.getViewport(viewportId) as CoreTypes.IVolumeViewport
                    await viewport.setVolumes([{ volumeId }])
                    if (viewportId.includes('coronal')) {
                        viewport.setOrientation(Enums.OrientationAxis.CORONAL)
                    } else if (viewportId.includes('sagittal')) {
                        viewport.setOrientation(Enums.OrientationAxis.SAGITTAL)
                    }
                }

                viewport.resetCamera()
                if (!isAxial) {
                    const { parallelScale } = viewport.getCamera();
                    if (parallelScale && parallelScale > 0) {
                        viewport.setCamera({
                            parallelScale: parallelScale * 1.5
                        });
                    }
                }

                const totalSliceCount = isAxial ? viewport.getImageIds().length : (viewport as CoreTypes.IVolumeViewport).getNumberOfSlices()
                const currentSliceIndex = viewport.getCurrentImageIdIndex()
                setTotalImageStackCount(totalSliceCount)
                setCurrentImageStackIndex(currentSliceIndex)
                viewport.render()
            }
        })().catch(error => {
            console.error('Viewport initialization failed', error)
        })
    }, [cornerstone, renderingEngine, viewportId, imageIds, volumeId])

    useEffect(() => {
        if (cornerstone && renderingEngine && elementRef.current && totalImageStackCount > 0) {
            const moveSlice = async () => {
                const targetIndex = Math.max(0, Math.min(currentImageStackIndex, totalImageStackCount - 1))
                if (viewportId.includes('axial')) {
                    const viewport = renderingEngine.getViewport(viewportId) as CoreTypes.IStackViewport
                    if (!viewport.getImageIds().length) return

                    await viewport.setImageIdIndex(targetIndex)

                } else {
                    const viewport = renderingEngine.getViewport(viewportId) as CoreTypes.IVolumeViewport
                    if (!viewport.getImageData()) return

                    await cornerstone.utilities.jumpToSlice(elementRef.current!, { imageIndex: targetIndex })
                    viewport.render()
                }
            }

            void moveSlice().catch(error => {
                console.error('Slice navigation failed', error)
            })
        }
    }, [cornerstone, renderingEngine, viewportId, currentImageStackIndex, totalImageStackCount])

    return (
        <section className="relative w-[50vw] h-full">
            <ImageStackPager
                currentImageStackIndex={currentImageStackIndex}
                totalImageStackCount={totalImageStackCount}
                setCurrentImageStackIndex={setCurrentImageStackIndex}
            />
            <div
                ref={elementRef}
                style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: 'black',
                    position: 'relative',
                    overflow: 'hidden',
                    display: 'block',
                    padding: 0,
                    textAlign: 'left',
                }}
            />
        </section>
    )
}
