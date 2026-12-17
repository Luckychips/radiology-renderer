import { useEffect, useRef, useState } from 'react'
import { RenderingEngine } from '@cornerstonejs/core'
import { type Types } from '@cornerstonejs/tools'
import vtkPolyData from '@kitware/vtk.js/Common/DataModel/PolyData'
import vtkPoints from '@kitware/vtk.js/Common/Core/Points'
import vtkCellArray from '@kitware/vtk.js/Common/Core/CellArray'
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper'
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor'
import vtkTexture from '@kitware/vtk.js/Rendering/Core/Texture'
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray'
import { useViewerStore } from '@/stores/mpr'
import type { SliceAxis } from '@/types/dicom'

interface Props {
    cornerstone: any
    renderingEngine: RenderingEngine
    toolGroup: Types.IToolGroup
    viewportId: string
    imageIds: string[]
    volumeId: string | null
}

export default function Volume3d({ cornerstone, renderingEngine, toolGroup, viewportId, imageIds, volumeId }: Props) {
    const { axialCurrentImageStackIndex, coronalCurrentImageStackIndex, sagittalCurrentImageStackIndex } = useViewerStore()
    const elementRef = useRef<HTMLDivElement>(null)
    const axialPlaneRef = useRef<any>(null)
    const coronalPlaneRef = useRef<any>(null)
    const sagittalPlaneRef = useRef<any>(null)
    const volumeRef = useRef<any>(null)
    const imageDataRef = useRef<any>(null)

    const [isInitialized, setIsInitialized] = useState(false)

    const initializeViewport = async (volumeId: string) => {
        const { Enums, setVolumesForViewports } = cornerstone

        renderingEngine.enableElement({
            viewportId,
            type: Enums.ViewportType.VOLUME_3D,
            element: elementRef.current!,
            defaultOptions: {
                background: [0, 0, 0],
            },
        })

        await setVolumesForViewports(
            renderingEngine,
            [{ volumeId }],
            [viewportId]
        )
        toolGroup.addViewport(viewportId, renderingEngine.id)
        const viewport = renderingEngine.getViewport(viewportId)
        return { viewport }
    }

    const initializeModel = (viewport: any) => {
        const entry = viewport.getActors().find((entry: any) => entry.referencedId === volumeId)
        if (!entry) {
            throw new Error('Volume actor not found')
        }

        const volume = cornerstone.cache.getVolume(volumeId)
        if (!volume) {
            throw new Error('Volume not found')
        }

        volumeRef.current = volume
        imageDataRef.current = volume.imageData
        const actor = entry.actor
        actor.setVisibility(false)
        return { actor }
    }

    const initializeCamera = (viewport: any) => {
        const imageData = imageDataRef.current
        if (imageData) {
            const center = imageData.getCenter()
            const bounds = imageData.getBounds()
            const distance = Math.max(bounds[1] - bounds[0], bounds[3] - bounds[2], bounds[5] - bounds[4]) * 2
            viewport.setCamera({
                focalPoint: center,
                position: [
                    center[0] + distance,
                    center[1] - distance,
                    center[2] + distance
                ],
                viewUp: [0, 0, 1]
            })

            viewport.resetCamera()
            viewport.render()
        }
    }

    const createPlaneActor = (    color: [number, number, number]) => {
        const points = vtkPoints.newInstance()
        points.setNumberOfPoints(4)

        const polys = vtkCellArray.newInstance({
            values: new Uint32Array([
                4, 0, 1, 2, 3
            ])
        })

        const polydata = vtkPolyData.newInstance()
        polydata.setPoints(points)
        polydata.setPolys(polys)

        const tcoords = vtkDataArray.newInstance({
            name: 'TextureCoordinates',
            numberOfComponents: 2,
            values: new Float32Array([
                0, 0,
                1, 0,
                1, 1,
                0, 1,
            ])
        })

        polydata.getPointData().setTCoords(tcoords)

        const mapper = vtkMapper.newInstance()
        mapper.setInputData(polydata)

        const texture = vtkTexture.newInstance()
        texture.setInterpolate(true)

        const actor = vtkActor.newInstance()
        actor.setMapper(mapper)
        actor.addTexture(texture)

        const property = actor.getProperty()
        property.setColor(1, 1, 1)
        property.setOpacity(1)
        property.setLighting(false)

        property.setEdgeVisibility(true)
        property.setEdgeColor(...color)
        property.setLineWidth(2)

        const canvas = document.createElement('canvas')
        return {
            actor,
            points,
            polydata,
            mapper,
            texture,
            canvas,
        }
    }

    const extractSliceTexture = (
        plane: any,
        axis: SliceAxis,
        sliceIndex: number,
        windowWidth = 80,
        windowCenter = 40
    ) => {
        const volume = volumeRef.current
        if (volume && plane) {
            const [nx, ny, nz] = volume.dimensions
            const voxelManager = volume.voxelManager
            if (!voxelManager) {
                throw new Error('VoxelManager not found')
            }

            const width = axis === 0 ? ny : nx
            const height = axis === 2 ? ny : nz
            const canvas = plane.canvas
            canvas.width = width
            canvas.height = height

            const ctx = canvas.getContext('2d')
            if (ctx) {
                const pixels = ctx.createImageData(width, height)
                const min = windowCenter - windowWidth / 2
                const max = windowCenter + windowWidth / 2
                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        let i = 0
                        let j = 0
                        let k = 0

                        if (axis === 2) {
                            // Axial
                            i = x
                            j = y
                            k = sliceIndex
                        } else if (axis === 1) {
                            // Coronal
                            i = x
                            j = sliceIndex
                            k = nz - 1 - y
                        } else {
                            // Sagittal
                            i = sliceIndex
                            j = x
                            k = nz - 1 - y
                        }

                        const value = Number(voxelManager.getAtIJK(i, j, k))
                        const gray = Number.isFinite(value)
                            ? Math.round(Math.max(0, Math.min(255, ((value - min) / (max - min)) * 255)))
                            : 0
                        const offset = (y * width + x) * 4
                        pixels.data[offset] = gray
                        pixels.data[offset + 1] = gray
                        pixels.data[offset + 2] = gray
                        pixels.data[offset + 3] = 255
                    }
                }

                ctx.putImageData(pixels, 0, 0)
                plane.texture.setCanvas(canvas)
                plane.texture.modified()
            }
        }
    }

    const updateSlicePlane = (plane: any, axis: SliceAxis, sliceIndex: number
    ) => {
        const imageData = imageDataRef.current
        if (imageData && plane && Number.isFinite(sliceIndex)) {
            const [nx, ny, nz] = imageData.getDimensions()
            const dimensions = [nx, ny, nz]
            const index = Math.max(0, Math.min(dimensions[axis] - 1, Math.round(sliceIndex)))

            let corners: number[][]
            if (axis === 2) {
                // Axial
                corners = [
                    [-0.5, -0.5, index],
                    [nx - 0.5, -0.5, index],
                    [nx - 0.5, ny - 0.5, index],
                    [-0.5, ny - 0.5, index]
                ]
            } else if (axis === 1) {
                // Coronal
                corners = [
                    [-0.5, index, -0.5],
                    [nx - 0.5, index, -0.5],
                    [nx - 0.5, index, nz - 0.5],
                    [-0.5, index, nz - 0.5]
                ]
            } else {
                // Sagittal
                corners = [
                    [index, -0.5, -0.5],
                    [index, ny - 0.5, -0.5],
                    [index, ny - 0.5, nz - 0.5],
                    [index, -0.5, nz - 0.5]
                ]
            }

            corners.forEach((ijk, pointIndex) => {
                const world = imageData.indexToWorld(ijk)
                plane.points.setPoint(pointIndex, world[0], world[1], world[2])
            })

            plane.points.modified()
            plane.polydata.modified()
            plane.mapper.modified()
            extractSliceTexture(plane, axis, index)
        }
    }

    const disposePlane = (plane: any) => {
        if (!plane) return

        plane.actor.delete()
        plane.mapper.delete()
        plane.texture.delete()
        plane.polydata.delete()
        plane.points.delete()
    }

    const initializePlanes = (viewport: any) => {
        const imageData = imageDataRef.current
        if (imageData) {
            const renderer = viewport.getRenderer()
            const [nx, ny, nz] = imageData.getDimensions()

            axialPlaneRef.current = createPlaneActor([1, 0, 0])
            coronalPlaneRef.current = createPlaneActor([0, 1, 0])
            sagittalPlaneRef.current = createPlaneActor([0, 0, 1])

            updateSlicePlane(axialPlaneRef.current, 2, Math.floor(nz / 2))
            updateSlicePlane(coronalPlaneRef.current, 1, Math.floor(ny / 2))
            updateSlicePlane(sagittalPlaneRef.current, 0, Math.floor(nx / 2))

            renderer.addActor(axialPlaneRef.current.actor)
            renderer.addActor(coronalPlaneRef.current.actor)
            renderer.addActor(sagittalPlaneRef.current.actor)

            viewport.render()
        }
    }

    const syncMprPlane = (planeRef: { current: any }, axis: SliceAxis, stackIndex: number
    ) => {
        if (imageDataRef.current && Number.isFinite(stackIndex)) {
            const viewport = renderingEngine.getViewport(viewportId)
            const renderer = viewport.getRenderer()
            const colors: Record<SliceAxis, [number, number, number]> = {
                2: [1, 0, 0], // Axial
                1: [0, 1, 0], // Coronal
                0: [0, 0, 1]  // Sagittal
            }
            const previousPlane = planeRef.current
            const newPlane = createPlaneActor(colors[axis])
            updateSlicePlane(newPlane, axis, stackIndex)

            if (previousPlane) {
                renderer.removeActor(previousPlane.actor)
            }

            renderer.addActor(newPlane.actor)
            planeRef.current = newPlane
            disposePlane(previousPlane)
            viewport.render()
        }
    }

    useEffect(() => {
        setIsInitialized(false)
        if (cornerstone && volumeId && imageIds.length > 0) {
            let cancelled = false
            const initialize = async () => {
                const { viewport } = await initializeViewport(volumeId)

                if (cancelled) return

                initializeModel(viewport)
                initializePlanes(viewport)
                initializeCamera(viewport)
                setIsInitialized(true)
            }

            void initialize().catch(error => {
                console.error('Volume3d initialization failed', error)
            })

            return () => {
                cancelled = true

                const viewport = renderingEngine.getViewport(viewportId)
                const renderer = viewport?.getRenderer()
                const planes = [axialPlaneRef, coronalPlaneRef, sagittalPlaneRef]
                planes.forEach(ref => {
                    const plane = ref.current
                    if (plane) {
                        const planes = [axialPlaneRef, coronalPlaneRef, sagittalPlaneRef]
                        planes.forEach(ref => {
                            if (ref.current) {
                                renderer?.removeActor(ref.current.actor)
                                disposePlane(ref.current)
                                ref.current = null
                            }
                        })
                    }
                })

                volumeRef.current = null
                imageDataRef.current = null
                toolGroup.removeViewports(renderingEngine.id, viewportId)
            }
        }
    }, [cornerstone, renderingEngine, toolGroup, viewportId, imageIds, volumeId])

    useEffect(() => {
        if (isInitialized) {
            syncMprPlane(axialPlaneRef, 2, axialCurrentImageStackIndex)
        }
    }, [isInitialized, axialCurrentImageStackIndex])

    useEffect(() => {
        if (isInitialized) {
            syncMprPlane(coronalPlaneRef, 1, coronalCurrentImageStackIndex)
        }
    }, [isInitialized, coronalCurrentImageStackIndex])

    useEffect(() => {
        if (isInitialized) {
            syncMprPlane(sagittalPlaneRef, 0, sagittalCurrentImageStackIndex)
        }
    }, [isInitialized, sagittalCurrentImageStackIndex])

    return (
        <section className="relative w-[50vw] h-full">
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
