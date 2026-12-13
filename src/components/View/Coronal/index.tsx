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

export default function Coronal({
    cornerstone,
    cornerstoneTools,
    renderingEngine,
    toolGroup,
    imageIds,
    volumeId,
}: Props) {
    const coronalCurrentImageStackIndex = useViewerStore(state => state.coronalCurrentImageStackIndex)
    const setCoronalCurrentImageStackIndex = useViewerStore(state => state.setCoronalCurrentImageStackIndex)

    return (
        <Abstracter
            cornerstone={cornerstone}
            cornerstoneTools={cornerstoneTools}
            renderingEngine={renderingEngine}
            toolGroup={toolGroup}
            viewportId="viewport-coronal"
            imageIds={imageIds}
            volumeId={volumeId}
            currentImageStackIndex={coronalCurrentImageStackIndex}
            setCurrentImageStackIndex={setCoronalCurrentImageStackIndex}
        />
    )
}
