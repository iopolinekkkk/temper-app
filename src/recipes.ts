export const ingredients = {
  espresso: { name: 'Эспрессо', color: '#62321d' },
  milk: { name: 'Молоко', color: '#f4cba3' },
  syrup: { name: 'Сироп', color: '#c47536' },
  water: { name: 'Вода', color: '#a5bcbc' },
}

export type Ingredient = keyof typeof ingredients

export type Layer = {
  ingredient: Ingredient
  volume: number
}

type Step = Layer & { portions: number; instruction: string }
export type Recipe = { name: string; steps: Step[] }

export const recipes: Recipe[] = [
  {
    name: 'Капучино',
    steps: [
      { ingredient: 'espresso', volume: 20, portions: 1, instruction: 'Налить эспрессо на дно.' },
      { ingredient: 'milk', volume: 80, portions: 1, instruction: 'Взбить молоко и влить сверху.' },
    ],
  },
  {
    name: 'Карамельный маккиато',
    steps: [
      { ingredient: 'syrup', volume: 5, portions: 3, instruction: 'Сделать три нажатия карамельного сиропа на дно.' },
      { ingredient: 'milk', volume: 65, portions: 1, instruction: 'Взбить и влить молоко.' },
      { ingredient: 'espresso', volume: 20, portions: 1, instruction: 'Влить эспрессо сверху.' },
    ],
  },
  {
    name: 'Американо',
    steps: [
      { ingredient: 'water', volume: 80, portions: 1, instruction: 'Налить горячую воду.' },
      { ingredient: 'espresso', volume: 20, portions: 1, instruction: 'Влить эспрессо сверху.' },
    ],
  },
]

export function recipeLayers(recipe: Recipe): Layer[] {
  return recipe.steps.flatMap(({ ingredient, volume, portions }) =>
    Array.from({ length: portions }, () => ({ ingredient, volume })),
  )
}
