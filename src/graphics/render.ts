import { StaticCanvas, type FabricObject } from 'fabric'
import './setup'

/** Rend un document Fabric (couverture, affiche) en image, repères masqués, éventuellement une seule zone. */
export async function renderDesign(json: unknown, w: number, h: number, mult: number, region?: { left: number; top: number; width: number; height: number }, format: 'jpeg' | 'png' = 'jpeg') {
  const el = document.createElement('canvas')
  const sc = new StaticCanvas(el, { width: w, height: h })
  await sc.loadFromJSON(json as Record<string, unknown>)
  sc.getObjects().forEach((o) => { if ((o as FabricObject & { edRole?: string }).edRole === 'guide') o.visible = false })
  sc.renderAll()
  const url = sc.toDataURL({ format, quality: 0.95, multiplier: mult, ...(region || {}) })
  sc.dispose()
  return url
}
