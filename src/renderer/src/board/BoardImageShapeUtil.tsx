import { ImageShapeUtil, type TLAsset, type VecModel } from 'tldraw'
import { getImportSize } from './importSize'

export class BoardImageShapeUtil extends ImageShapeUtil {
  override createShapeForAsset(asset: TLAsset, position: VecModel) {
    const shape = super.createShapeForAsset(asset, position)
    if (!shape || shape.type !== 'image' || asset.type !== 'image') return shape
    return {
      ...shape,
      props: {
        ...shape.props,
        ...getImportSize(asset.props.w, asset.props.h, this.editor.getZoomLevel()),
      },
    }
  }
}
