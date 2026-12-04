import PolarDiagram from '../models/PolarDiagram';

/**
 * Ensure the factory Lagoon 440 polar exists in the database so that
 * GET /api/polars/default/lagoon440 and the public polar browser work
 * on a fresh install.
 *
 * The polar data itself lives in the shared front-end module
 * (src/data/lagoon440Polar.ts) and is passed in by the caller
 * (see backend/scripts/seed-default-polar.ts) so there is a single
 * source of truth for the numbers.
 */
export interface DefaultPolarInput {
  name: string;
  boatType: string;
  boatModel: string;
  description?: string;
  length: number;
  beam: number;
  displacement: number;
  sailArea: Record<string, number | undefined>;
  polarData: unknown[];
}

export async function ensureDefaultPolar(source: DefaultPolarInput): Promise<'created' | 'exists'> {
  const existing = await PolarDiagram.findOne({ boatModel: source.boatModel, isDefault: true });
  if (existing) return 'exists';

  await PolarDiagram.create({
    name: source.name,
    boatType: source.boatType,
    boatModel: source.boatModel,
    description: source.description,
    length: source.length,
    beam: source.beam,
    displacement: source.displacement,
    sailArea: source.sailArea,
    polarData: source.polarData,
    isDefault: true,
    isPublic: true,
  });
  return 'created';
}
