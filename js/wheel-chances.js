// Half the probability is shared equally, leaving space for the names even
// when one game's popularity dwarfs the others. Nulls get the known mean.
export function probabilities(values, elimination) {
  if (!values.length) return [];
  const known = values.filter(Number.isFinite);
  const mean = known.reduce((sum, v) => sum + v, 0) / known.length || 1;
  const weights = values.map(value => {
    const strength = Math.max(.05, (Number.isFinite(value) ? value : mean) / mean);
    return elimination ? 1 / strength : strength;
  });
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map(w => .5 / weights.length + .5 * w / total);
}
