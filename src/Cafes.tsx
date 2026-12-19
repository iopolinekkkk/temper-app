import { createContext, useContext, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Ellipsis, Plus, Search, Store } from 'lucide-react'
import { api, type User } from './api'
import { percent, Statistics, Remote, type Stats } from './Profiles'
import { Sheet } from './Sheet'

type Ref = { id: string; version: string }
export type Cafe = Ref & { name: string; address: string; staff: number; correct: number; total: number }
export type Employee = Omit<User, 'role'> &
  Ref & { role: 'student' | 'mentor'; correct: number; total: number; cafe_id: string | null; mentor_id: string | null }
export const fullName = (u: User) => [u.name, u.surname].filter(Boolean).join(' ') || u.login
export const matches = (query: string, ...fields: (string | null)[]) => {
  const text = fields.join(' ').toLocaleLowerCase('ru')
  return query
    .trim()
    .toLocaleLowerCase('ru')
    .split(/\s+/)
    .every((t) => text.includes(t))
}
const empty = 'Кофейня не назначена'
export const cafeName = (cafes: Cafe[], id: string | null) => cafes.find((c) => c.id === id)?.name ?? empty
const location = (c?: Cafe) => (c ? c.name + ' · ' + c.address : empty)
const identity = (u: Employee) => fullName(u) + ' · ' + u.login
const ref = ({ id, version }: Ref) => ({ id, version })
export const DirectoryContext = createContext<{ cafes: Cafe[]; conflict: (message: string) => void }>({
  cafes: [],
  conflict: () => {},
})
export function CafeSelect({
  value,
  set,
  filter = false,
}: {
  value: string
  set: (id: string) => void
  filter?: boolean
}) {
  const { cafes } = useContext(DirectoryContext)
  return (
    <select aria-label="Кофейня" value={value} onChange={(e) => set(e.target.value)}>
      {filter && <option value="all">Все кофейни</option>}
      <option value="">{filter ? 'Без кофейни' : 'Не назначена'}</option>
      {cafes.map((c) => (
        <option key={c.id} value={c.id}>
          {location(c)}
        </option>
      ))}
    </select>
  )
}
export function SearchBox({
  query,
  set,
  placeholder,
}: {
  query: string
  set: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <Search size={18} />
      <input
        aria-label="Поиск"
        placeholder={placeholder}
        type="search"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Filters({
  filter,
  choose,
  all = true,
}: {
  filter: string
  choose: (s: string) => void
  all?: boolean
}) {
  return (
    <div className="segmented">
      {(all ? ['Все', 'Стажёры', 'Наставники'] : ['Наставники', 'Стажёры']).map((k) => (
        <button key={k} aria-pressed={filter === k} onClick={() => choose(k)}>
          {k}
        </button>
      ))}
    </div>
  )
}
export function byRole(u: Employee, filter: string) {
  return filter === 'Все' || u.role === (filter === 'Стажёры' ? 'student' : 'mentor')
}
type Props = { rows: Employee[]; close: () => void; done: () => void }
export function Assignments({
  rows,
  close,
  done,
  cafe,
  mentor,
  person,
}: Props & { cafe?: Cafe; mentor?: Employee; person?: Employee }) {
  const { cafes, conflict } = useContext(DirectoryContext)
  const [query, search] = useState('')
  const [filter, choose] = useState('Все')
  const [dest, setDest] = useState(person?.cafe_id ?? '')
  const [ids, pick] = useState<string[]>(person ? [person.id] : [])
  const [confirm, review] = useState(false)
  const [error, setError] = useState('')
  const [busy, wait] = useState(false)
  const destination = cafe ?? cafes.find((c) => c.id === dest)
  const target = mentor ?? destination
  const selected = person ? [person] : rows.filter((u) => ids.includes(u.id))
  const dependents = rows.filter((u) => u.mentor_id && ids.includes(u.mentor_id) && !ids.includes(u.id))
  const manager = (u: Employee) => rows.find((m) => m.id === u.mentor_id)
  const from = (u: Employee) =>
    mentor ? (manager(u) ? identity(manager(u)!) : 'Не назначен') : location(cafes.find((c) => c.id === u.cafe_id))
  const to = mentor ? identity(mentor) : location(destination)
  const available = rows
    .filter((u) =>
      mentor
        ? u.role === 'student' && u.mentor_id !== mentor.id && u.cafe_id === mentor.cafe_id
        : u.cafe_id !== cafe?.id,
    )
    .filter((u) => byRole(u, filter) && matches(query, u.name, u.surname, u.login))
  const occupied = (u: Employee) => Number(!!(mentor ? u.mentor_id : u.cafe_id))
  available.sort((a, b) => occupied(a) - occupied(b))
  const detached = selected.filter((u) => u.mentor_id && !ids.includes(u.mentor_id)).concat(dependents)
  const warning = mentor ? selected.some(occupied) : detached.length > 0 || selected.some(occupied)
  async function save() {
    if (warning && !confirm) {
      review(true)
      return
    }
    wait(true)
    try {
      await api('admin/assignments', {
        action: mentor ? 'assign' : 'move',
        target: target ? ref(target) : null,
        selected: selected.map(ref),
        ...(!mentor ? { dependents: dependents.map(ref) } : {}),
      })
      done()
    } catch (e) {
      if ((e as { status?: number }).status === 409) conflict((e as Error).message)
      else {
        setError((e as Error).message)
        wait(false)
      }
    }
  }
  return (
    <Sheet
      title={
        confirm
          ? 'Подтвердите перевод'
          : mentor
            ? 'Назначить стажёров'
            : person
              ? 'Кофейня сотрудника'
              : 'Добавить сотрудника'
      }
      close={() => {
        if (!busy) close()
      }}
    >
      {confirm ? (
        <div className="review">
          {selected.map((u) => (
            <p key={u.id}>
              <b>{identity(u)}</b>
              <br />
              {from(u)} → {to}
            </p>
          ))}
          {!mentor && (
            <p>
              {detached.length
                ? 'Останутся без наставника — ' + detached.map(identity).join(', ') + '.'
                : 'Все привязки сохранятся.'}{' '}
              История тренировок останется в прежних кофейнях.
            </p>
          )}
        </div>
      ) : person ? (
        <>
          <p>{identity(person)}</p>
          <label>
            Кофейня
            <CafeSelect value={dest} set={setDest} />
          </label>
        </>
      ) : (
        <>
          <p>{to}</p>
          <SearchBox query={query} set={search} placeholder="Имя, фамилия или логин" />
          {!mentor && <Filters filter={filter} choose={choose} />}
          {!available.length && (
            <p className="empty">{mentor ? 'Нет доступных стажёров' : 'Нет доступных сотрудников'}</p>
          )}
          {available.map((u) => (
            <label key={u.id} className="pick">
              <input
                type="checkbox"
                checked={ids.includes(u.id)}
                onChange={(e) => pick(e.target.checked ? [...ids, u.id] : ids.filter((id) => id !== u.id))}
              />
              <span>
                {identity(u)}
                <small>
                  {mentor ? 'Наставник — ' : u.role === 'mentor' ? 'Наставник · ' : 'Стажёр · '}
                  {from(u)}
                </small>
              </span>
            </label>
          ))}
        </>
      )}
      <div className="batch-footer">
        <p role="alert">{error}</p>
        <button
          className="primary"
          disabled={busy || !selected.length || (!!person && dest === (person.cafe_id ?? ''))}
          onClick={save}
        >
          {confirm
            ? 'Подтвердить'
            : mentor
              ? 'Назначить выбранных'
              : person
                ? dest
                  ? 'Сохранить'
                  : 'Убрать из кофейни'
                : 'Добавить выбранных'}
        </button>
        {confirm && (
          <button className="clear-button" disabled={busy} onClick={() => review(false)}>
            Назад
          </button>
        )}
      </div>
    </Sheet>
  )
}

function CafeForm({ cafe, close, done }: { cafe?: Cafe; close: () => void; done: (id: string) => void }) {
  const [error, setError] = useState('')
  const [busy, wait] = useState(false)
  const { conflict } = useContext(DirectoryContext)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    wait(true)
    try {
      const result = await api<Ref>('admin/cafes' + (cafe ? '/' + cafe.id : ''), { ...data, version: cafe?.version })
      done(result.id)
    } catch (e) {
      const msg = (e as Error).message
      if (msg.startsWith('Данные изменились')) conflict(msg)
      else {
        setError(msg)
        wait(false)
      }
    }
  }
  return (
    <Sheet
      title={cafe ? 'Изменить кофейню' : 'Новая кофейня'}
      close={() => {
        if (!busy) close()
      }}
    >
      <form onSubmit={submit}>
        <label>
          Название кофейни
          <input name="name" required maxLength={120} defaultValue={cafe?.name} />
        </label>
        <label>
          Адрес кофейни
          <input name="address" required maxLength={240} defaultValue={cafe?.address} />
        </label>
        <p role="alert">{error}</p>
        <button className="primary" disabled={busy}>
          {cafe ? 'Сохранить' : 'Создать кофейню'}
        </button>
      </form>
    </Sheet>
  )
}

export function CafeList({
  query,
  search,
  open,
  created,
}: {
  query: string
  search: (v: string) => void
  open: (id: string) => void
  created: (id: string) => void
}) {
  const { cafes } = useContext(DirectoryContext)
  const [adding, show] = useState(false)
  const result = cafes.filter((c) => matches(query, c.name, c.address))
  return (
    <>
      <div className="row">
        <h1>Кофейни</h1>
        <button className="square" aria-label="Создать кофейню" onClick={() => show(true)}>
          <Plus size={22} />
        </button>
      </div>
      <SearchBox query={query} set={search} placeholder="Название или адрес" />
      {!cafes.length ? (
        <div className="profile">
          <div className="profile-mark">
            <Store size={29} />
          </div>
          <h2>Пока нет кофеен</h2>
          <button className="clear-button" onClick={() => show(true)}>
            Создать первую кофейню
          </button>
        </div>
      ) : (
        <div className="recipe-list">
          {!result.length && <p className="empty">Кофейни не найдены</p>}
          {result.map((c) => (
            <button key={c.id} className="person cafe-row" onClick={() => open(c.id)}>
              <span>
                {c.name}
                <small>{c.address}</small>
                <small>Сотрудников — {c.staff}</small>
              </span>
              <b>{percent(c)}</b>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
      )}
      {adding && <CafeForm close={() => show(false)} done={created} />}
    </>
  )
}

export function CafeCard({
  cafe,
  rows,
  stats,
  filter,
  choose,
  back,
  open,
  refresh,
}: {
  cafe: Cafe
  rows: Employee[]
  stats: Stats
  filter: string
  choose: (s: string) => void
  back: () => void
  open: (id: string) => void
  refresh: () => void
}) {
  const [modal, show] = useState<'menu' | 'edit' | 'add' | null>(null)
  const staff = rows.filter((u) => u.cafe_id === cafe.id)
  const mentors = staff.filter((u) => u.role === 'mentor')
  const list = staff.filter((u) => byRole(u, filter))
  function subtitle(u: Employee) {
    if (u.role === 'mentor') return 'Учеников — ' + staff.filter((s) => s.mentor_id === u.id).length
    const m = mentors.find((m) => m.id === u.mentor_id)
    return 'Наставник — ' + (m ? fullName(m) : 'Не назначен')
  }
  return (
    <>
      <div className="row">
        <button className="clear-button" onClick={back}>
          <ChevronLeft size={17} />
          Назад
        </button>
        <button className="square" aria-label="Управление кофейней" onClick={() => show('menu')}>
          <Ellipsis size={22} />
        </button>
      </div>
      <div className="profile">
        <h2>{cafe.name}</h2>
        <p>{cafe.address}</p>
        <Statistics
          data={stats}
          overview
          detail
          staff={
            <div className="stats breakdown staff-summary">
              <h3>Сотрудники · {staff.length}</h3>
              <p>
                Наставники<b>{mentors.length}</b>
              </p>
              <p>
                Стажёры<b>{staff.length - mentors.length}</b>
              </p>
            </div>
          }
        />
      </div>
      <h3 className="subheading">Состав кофейни</h3>
      <button className="primary add staff-add" onClick={() => show('add')}>
        <Plus size={18} />
        Добавить сотрудника
      </button>
      <Filters all={false} filter={filter} choose={choose} />
      <div className="recipe-list">
        {!list.length && (
          <p className="empty">{filter === 'Наставники' ? 'Пока нет наставников' : 'Пока нет стажёров'}</p>
        )}
        {list.map((u) => (
          <button className="person" key={u.id} onClick={() => open(u.id)}>
            <span>
              {fullName(u)}
              <small>{subtitle(u)}</small>
            </span>
            <b>{percent(u)}</b>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      {modal === 'menu' && (
        <Sheet title="Управление" close={() => show(null)}>
          <button className="menu-item" onClick={() => show('edit')}>
            Изменить кофейню
            <ChevronRight size={17} />
          </button>
        </Sheet>
      )}
      {modal === 'edit' && <CafeForm cafe={cafe} close={() => show(null)} done={() => refresh()} />}
      {modal === 'add' && <Assignments cafe={cafe} rows={rows} close={() => show(null)} done={refresh} />}
    </>
  )
}
