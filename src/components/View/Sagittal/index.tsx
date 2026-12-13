import { RenderingEngine } from '@cornerstonejs/core'
import { type Types } from '@cornerstonejs/tools'
import { Abstracter } from '@/components'
import { useViewerStore } from '@/stores/mpr'

interface Props {
    cornerstone: any
    cornerstoneTools: any
    renderingEngine: RenderingEngine
    toolGroup: Types.IToolGroup
    imageIds: string[]
    volumeId: string | null
}

export default function Sagittal({
    cornerstone,
    cornerstoneTools,
    renderingEngine,
    toolGroup,
    imageIds,
    volumeId,
}: Props) {
    const sagittalCurrentImageStackIndex = useViewerStore(state => state.sagittalCurrentImageStackIndex)
    const setSagittalCurrentImageStackIndex = useViewerStore(state => state.setSagittalCurrentImageStackIndex)

    return (
        <Abstracter
            cornerstone={cornerstone}
            cornerstoneTools={cornerstoneTools}
            renderingEngine={renderingEngine}
            toolGroup={toolGroup}
            viewportId="viewport-sagittal"
            imageIds={imageIds}
            volumeId={volumeId}
            currentImageStackIndex={sagittalCurrentImageStackIndex}
            setCurrentImageStackIndex={setSagittalCurrentImageStackIndex}
        />
    )
}
