export const ingredients = {
  espresso: { name: 'Эспрессо', color: '#b5723c' },
  milk: { name: 'Взбитое молоко', color: '#ffe2bd' },
  microfoam: { name: 'Молоко с микропеной', color: '#f4d0a6' },
  coldMilk: { name: 'Холодное молоко', color: '#f8ead6' },
  syrup: { name: 'Карамельный сироп', color: '#df9449' },
  water: { name: 'Горячая вода', color: '#a5d6e5' },
  chocolate: { name: 'Шоколадный соус', color: '#9a624d' },
  ice: { name: 'Лёд', color: '#c4e7ef' },
}

export type Ingredient = keyof typeof ingredients
export const milkOptions = ['milk', 'microfoam', 'coldMilk'] as const
export type Layer = { ingredient: Ingredient; volume: number }
type Step = Layer & { portions: number; instruction: string }
export const vessels = {
  demitasse: { name: 'Маленькая чашка', capacity: 60 },
  cup: { name: 'Чашка', capacity: 200 },
  glass: { name: 'Стакан', capacity: 200 },
  tall: { name: 'Высокий стакан', capacity: 300 },
}
export type Vessel = keyof typeof vessels
type Control = Exclude<Ingredient, 'microfoam' | 'coldMilk'>

export const categories = {
  black: { name: 'Чёрный кофе', controls: ['espresso', 'water', 'milk', 'syrup'] },
  milk: { name: 'Молочные', controls: ['espresso', 'milk', 'syrup', 'water'] },
  specialty: { name: 'Авторские и холодные', controls: ['espresso', 'milk', 'syrup', 'chocolate', 'ice', 'water'] },
} satisfies Record<string, { name: string; controls: Control[] }>

export type Recipe = {
  id: string
  name: string
  category: keyof typeof categories
  vessel: Vessel
  training?: boolean
  foam?: number
  steps: Step[]
}

export const recipes: Recipe[] = [
  {
    id: 'americano', name: 'Американо', category: 'black', vessel: 'glass',
    steps: [
      { ingredient: 'water', volume: 160, portions: 1, instruction: 'Налить горячую воду.' },
      { ingredient: 'espresso', volume: 40, portions: 1, instruction: 'Влить эспрессо сверху.' },
    ],
  },
  {
    id: 'double', name: 'Двойной эспрессо', category: 'black', vessel: 'demitasse', training: true,
    steps: [{ ingredient: 'espresso', volume: 25, portions: 2, instruction: 'Налить две порции эспрессо.' }],
  },
  {
    id: 'cappuccino', name: 'Капучино', category: 'milk', vessel: 'cup', foam: 26,
    steps: [
      { ingredient: 'espresso', volume: 40, portions: 1, instruction: 'Налить эспрессо на дно.' },
      { ingredient: 'milk', volume: 160, portions: 1, instruction: 'Взбить и влить молоко с плотной пеной.' },
    ],
  },
  {
    id: 'latte', name: 'Латте', category: 'milk', vessel: 'tall', foam: 10, training: true,
    steps: [
      { ingredient: 'espresso', volume: 30, portions: 1, instruction: 'Налить эспрессо на дно.' },
      { ingredient: 'milk', volume: 230, portions: 1, instruction: 'Влить взбитое молоко с небольшим слоем пены.' },
    ],
  },
  {
    id: 'flat', name: 'Флэт уайт', category: 'milk', vessel: 'cup', training: true,
    steps: [
      { ingredient: 'espresso', volume: 30, portions: 2, instruction: 'Налить две порции эспрессо.' },
      { ingredient: 'microfoam', volume: 130, portions: 1, instruction: 'Влить молоко с тонкой микропеной.' },
    ],
  },
  {
    id: 'macchiato', name: 'Карамельный маккиато', category: 'specialty', vessel: 'glass', foam: 15,
    steps: [
      { ingredient: 'syrup', volume: 10, portions: 3, instruction: 'Сделать три нажатия карамельного сиропа на дно.' },
      { ingredient: 'milk', volume: 130, portions: 1, instruction: 'Взбить и влить молоко.' },
      { ingredient: 'espresso', volume: 40, portions: 1, instruction: 'Влить эспрессо сверху.' },
    ],
  },
  {
    id: 'mocha', name: 'Мокка', category: 'specialty', vessel: 'cup', foam: 16, training: true,
    steps: [
      { ingredient: 'chocolate', volume: 20, portions: 1, instruction: 'Налить шоколадный соус.' },
      { ingredient: 'espresso', volume: 30, portions: 1, instruction: 'Добавить эспрессо.' },
      { ingredient: 'milk', volume: 140, portions: 1, instruction: 'Влить взбитое молоко.' },
    ],
  },
  {
    id: 'iced', name: 'Айс-латте', category: 'specialty', vessel: 'tall', training: true,
    steps: [
      { ingredient: 'ice', volume: 60, portions: 1, instruction: 'Положить порцию льда.' },
      { ingredient: 'coldMilk', volume: 190, portions: 1, instruction: 'Влить холодное молоко.' },
      { ingredient: 'espresso', volume: 30, portions: 1, instruction: 'Влить эспрессо сверху.' },
    ],
  },
]

export function recipeLayers(recipe: Recipe): Layer[] {
  return recipe.steps.flatMap(({ ingredient, volume, portions }) =>
    Array.from({ length: portions }, () => ({ ingredient, volume })),
  )
}

export function portion(recipe: Recipe, ingredient: Ingredient) {
  return recipe.steps.find(step => step.ingredient === ingredient)?.volume ?? vessels[recipe.vessel].capacity / 10
}

export function totalVolume(layers: Layer[]) {
  return layers.reduce((sum, layer) => sum + layer.volume, 0)
}
