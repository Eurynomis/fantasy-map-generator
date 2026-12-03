import { rerollNatural } from '../gen/reroll';
import { previewImage, type PreviewImage } from '../render/preview';
import { styleById } from '../render/style';
import type { PreviewRequest } from './protocol';
import type { World } from '../gen/world';

/** One option of "Show 4 options": the re-roll for `key`, drawn small. Shared by the worker and the fallback on the page. */
export function previewOption(req: Pick<PreviewRequest, 'world' | 'reroll' | 'styleId'>, key: string): PreviewImage {
  const { natural } = rerollNatural(req.world, { ...req.reroll, realms: false, key });
  return previewImage(natural as unknown as World, styleById(req.styleId));
}
