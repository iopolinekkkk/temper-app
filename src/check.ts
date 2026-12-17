import { milkOptions, portion, recipeLayers, totalVolume, vessels, type Ingredient, type Recipe } from './recipes'

export type Mistake = { code: string; label: string; actual?: number; expected?: number }
const labels = {
  espresso: ['Пропущен эспрессо', 'Лишний эспрессо', 'эспрессо'],
  syrup: ['Пропущен сироп', 'Лишний сироп', 'сиропа'],
  chocolate: ['Пропущен шоколад', 'Лишний шоколад', 'шоколада'],
  ice: ['Пропущен лёд', 'Лёд в горячем напитке', 'льда'],
  water: ['Пропущена вода', 'Лишняя вода', 'воды'],
  milk: ['Пропущено молоко', 'Лишнее молоко', 'молока'],
}

export function mismatch(recipe: Recipe, items: Ingredient[]) {
  const layers = items.map((ingredient) => ({ ingredient, volume: portion(recipe, ingredient) }))
  if (!items.length || totalVolume(layers) > vessels[recipe.vessel].capacity)
    throw new RangeError('Объём вне допустимых границ')
  const errors: Mistake[] = []
  const expected = recipeLayers(recipe).map((layer) => layer.ingredient)
  const isMilk = (key: Ingredient) => milkOptions.some((option) => option === key)
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const matches = (item: Ingredient) => (key === 'milk' ? isMilk(item) : item === key)
    const want = expected.filter(matches)
    const got = items.filter(matches)
    if (key === 'milk' && want.length && got.some((item) => item !== want[0])) {
      errors.push({ code: 'milk_type', label: 'Неверный вид молока' })
    }
    if (got.length === want.length) continue
    const [missing, extra, genitive] = labels[key]
    // Only cold recipes include ice. Never infer temperature from category.
    const kind = !want.length ? 'extra' : !got.length && key !== 'syrup' ? 'missing' : 'quantity'
    const label = kind === 'extra' ? extra : kind === 'missing' ? missing : 'Неверное количество ' + genitive
    errors.push({ code: kind + '_' + key, label, actual: got.length, expected: want.length })
  }
  if (!errors.length && expected.some((item, i) => item !== items[i])) {
    errors.push({ code: 'order', label: 'Нарушен порядок сборки' })
  }
  return errors
}
