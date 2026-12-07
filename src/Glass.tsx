import { ingredients, totalVolume, vessels, type Layer, type Recipe } from './recipes'

export function Glass({ recipe, layers, miniature = false, pouring = false }: {
  recipe: Recipe
  layers: Layer[]
  miniature?: boolean
  pouring?: boolean
}) {
  const capacity = vessels[recipe.vessel].capacity
  const description = layers.length
    ? 'Слои снизу вверх: ' + layers.map(layer => `${ingredients[layer.ingredient].name} ${layer.volume} мл`).join(', ')
    : 'Стакан пуст'
  const last = layers.at(-1)?.ingredient

  return (
    <div className={`vessel vessel--${recipe.vessel}${miniature ? ' vessel--mini' : ''}`}
      role={miniature ? undefined : 'img'} aria-hidden={miniature || undefined} aria-label={miniature ? undefined : description}>
      {pouring && last && (
        <div key={layers.length} className={`pour pour--${last}`} style={{ color: ingredients[last].color }}>
          {last === 'syrup' && <span className="pump" />}
          {last === 'ice' ? <span className="ice-drop" /> : <span className="stream" />}
        </div>
      )}
      <div className="vessel-handle" />
      <div className="vessel-body">
        <div className="vessel-fill">
          {layers.map(({ ingredient, volume }, index) => (
            <div key={index} className={`liquid liquid--${ingredient}`} style={{ height: `${volume / capacity * 100}%` }}>
              {ingredient === 'milk' && <span className="foam" style={{ height: `${recipe.foam ?? 12}%` }} />}
              {ingredient === 'microfoam' && <span className="foam" style={{ height: '6%' }} />}
              {ingredient === 'ice' && <div className="ice-cubes"><i /><i /><i /></div>}
            </div>
          ))}
        </div>
      </div>
      <div className="vessel-rim" />
    </div>
  )
}

export function Bar({ recipe, layers, pouring }: { recipe: Recipe; layers: Layer[]; pouring: boolean }) {
  const percent = Math.round(totalVolume(layers) / vessels[recipe.vessel].capacity * 100)
  return (
    <div className="bar">
      <div className="bar-scene">
        <Glass recipe={recipe} layers={layers} pouring={pouring} />
        <div className="drip-tray" aria-hidden="true" />
      </div>
      <p className="fill-label"><span>{vessels[recipe.vessel].name}</span><strong>{percent}%</strong></p>
    </div>
  )
}
