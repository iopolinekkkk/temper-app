import { Sheet } from './Sheet'
import { useState, useLayoutEffect, type ReactNode, type FormEvent } from 'react'
import {
  ChevronRight,
  Plus,
  Ellipsis,
  Eye,
  EyeOff,
  Search,
  ChevronLeft,
  Users,
  KeyRound,
  LogOut,
  UserRound,
} from 'lucide-react'
import { api, type User } from './api'
import { Remote, Statistics, percent, type Stats } from './Profiles'

type Role = 'student' | 'mentor'
type Employee = Omit<User, 'role'> & { role: Role; correct: number; total: number }
type Detail = Employee & Stats & { mentor_id: string | null; students: Employee[] }
type Overview = Stats & { students: number; mentors: number; active: number }
const label = { student: 'Стажёр', mentor: 'Наставник' }
const fullName = (u: User) => [u.name, u.surname].filter(Boolean).join(' ') || u.login
const base = 'admin/users'
const titles = {
  create: 'Новый сотрудник',
  edit: 'Изменить данные',
  assign: 'Назначить наставника',
  password: 'Сбросить пароль',
  role: 'Изменить роль',
  delete: 'Удалить аккаунт',
  own: 'Сменить пароль',
  menu: 'Управление',
}
type Action = keyof typeof titles
function Secret({ name, text }: { name: string; text: string }) {
  const [show, toggle] = useState(false)
  const Icon = show ? EyeOff : Eye
  return (
    <div className="secret">
      <label>
        {text}
        <input
          type={show ? 'text' : 'password'}
          required
          maxLength={256}
          name={name}
          autoComplete={name === 'current' ? 'current-password' : 'new-password'}
        />
      </label>
      <button
        type="button"
        className="square"
        onClick={() => toggle(!show)}
        aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}
      >
        <Icon size={18} />
      </button>
    </div>
  )
}

function Controls({
  target,
  rows,
  initial,
  close,
  done,
}: {
  target?: Detail
  rows: Employee[]
  initial: Action
  close: () => void
  done: () => void
}) {
  const [action, setAction] = useState(initial)
  const [role, setRole] = useState<Role>('student')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const student = target?.role === 'student'
  const next = student ? 'mentor' : 'student'
  const personal = action === 'edit' || action === 'create'
  const resetting = action === 'own' || action === 'password'
  const menu: Action[] = ['edit', ...(student ? ['assign' as const] : []), 'role', 'password', 'delete']
  const title = (key: Action) =>
    key === 'assign' && target?.mentor_id ? 'Сменить или открепить наставника' : titles[key]
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(e.currentTarget))
    if (resetting && values.password !== values.repeat) {
      setError('Пароли не совпадают')
      return
    }
    delete values.repeat
    setBusy(true)
    setError('')
    try {
      const path = target ? base + '/' + target.id : action === 'own' ? 'admin/password' : base
      const body: Record<string, unknown> = { ...values }
      if (target) body.action = action
      if (action === 'create') body.role = role
      if (action === 'role') body.role = next
      if (action === 'delete') body.role = target?.role
      if (body.mentorId === '') body.mentorId = null
      await api(path, body)
      done()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Sheet
      title={title(action)}
      close={() => {
        if (!busy) close()
      }}
    >
      {target && (
        <p className="identity">
          {fullName(target)} · {target.login}
        </p>
      )}
      {action === 'menu' ? (
        menu.map((k) => (
          <button className={'menu-item ' + k} key={k} onClick={() => setAction(k)}>
            {title(k)}
            <ChevronRight size={17} />
          </button>
        ))
      ) : (
        <form onSubmit={submit}>
          {personal && (
            <>
              <label>
                Имя
                <input name="name" required maxLength={64} defaultValue={target?.name ?? ''} />
              </label>
              <label>
                Фамилия
                <input name="surname" required maxLength={64} defaultValue={target?.surname ?? ''} />
              </label>
              <label>
                Логин
                <input
                  name="login"
                  autoCapitalize="none"
                  autoComplete="off"
                  required
                  maxLength={64}
                  defaultValue={target?.login}
                />
              </label>
            </>
          )}
          {action === 'create' && (
            <>
              <Secret name="password" text="Пароль" />
              <fieldset>
                <legend>Роль</legend>
                <div className="segmented">
                  {(['student', 'mentor'] as const).map((r) => (
                    <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
                      {label[r]}
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {(action === 'assign' || (action === 'create' && role === 'student')) && (
            <label>
              Наставник
              <select name="mentorId" defaultValue={target?.mentor_id ?? ''}>
                <option value="">{target?.mentor_id ? 'Открепить от наставника' : 'Не назначен'}</option>
                {rows
                  .filter((r) => r.role === 'mentor')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {fullName(m)} · {m.login}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {action === 'own' && <Secret name="current" text="Текущий пароль" />}
          {resetting && (
            <>
              <Secret name="password" text="Новый пароль" />
              <Secret name="repeat" text="Повторите новый пароль" />
              <p>После сохранения потребуется войти заново на всех устройствах.</p>
            </>
          )}
          {action === 'role' && (
            <p>
              Новая роль — {label[next].toLowerCase()}.{' '}
              {student
                ? 'Привязка к наставнику будет снята.'
                : 'Все ученики будут откреплены. Стажёр останется без наставника.'}{' '}
              История тренировок сохранится. Потребуется повторный вход.
            </p>
          )}
          {action === 'delete' && (
            <p>
              Аккаунт и личная история тренировок будут удалены безвозвратно.{' '}
              {!student && 'Ученики будут откреплены. Их аккаунты и результаты сохранятся.'}
            </p>
          )}
          <p role="alert">{error}</p>
          <button className="primary" disabled={busy}>
            {action === 'create'
              ? 'Создать аккаунт'
              : action === 'delete'
                ? 'Удалить аккаунт'
                : action === 'role'
                  ? 'Изменить роль'
                  : 'Сохранить'}
          </button>
          <button className="clear-button" type="button" disabled={busy} onClick={close}>
            Отмена
          </button>
        </form>
      )}
    </Sheet>
  )
}

function Dashboard({ user, logout }: { user: User; logout: () => void }) {
  const [modal, open] = useState<'roles' | 'own' | null>(null)
  const [error, setError] = useState('')
  return (
    <section className="profile dashboard">
      <div className="profile-mark">
        <UserRound size={32} strokeWidth={1.4} />
      </div>
      <h2>{fullName(user)}</h2>
      <p>Администратор</p>
      <div className="row">
        <button className="clear-button" onClick={() => open('own')}>
          <KeyRound size={15} /> Сменить пароль
        </button>
        <button
          className="clear-button"
          onClick={async () => {
            try {
              await api('logout', {})
              logout()
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          <LogOut size={15} /> Выйти
        </button>
      </div>
      <p role="alert">{error}</p>
      {modal === 'own' && <Controls rows={[]} initial="own" close={() => open(null)} done={logout} />}
      <Remote<Overview> path="admin/overview">
        {(data) => (
          <>
            <div className="metrics">
              <button className="stats" onClick={() => open('roles')}>
                <span>Пользователи</span>
                <strong>{data.mentors + data.students}</strong>
                <span>
                  По ролям <ChevronRight size={14} />
                </span>
              </button>
              <div className="stats">
                <h3>Активные стажёры</h3>
                <strong>
                  {data.active}
                  <small> из {data.students}</small>
                </strong>
                <p>За последние 7 дней</p>
              </div>
            </div>
            <Statistics data={data} overview />
            {modal === 'roles' && (
              <Sheet title="Пользователи" close={() => open(null)}>
                <div className="breakdown">
                  <p>
                    Стажёры<b>{data.students}</b>
                  </p>
                  <p>
                    Наставники<b>{data.mentors}</b>
                  </p>
                </div>
              </Sheet>
            )}
          </>
        )}
      </Remote>
    </section>
  )
}

function People({ rows, open }: { rows: Employee[]; open: (id: string) => void }) {
  return (
    <div className="recipe-list">
      {!rows.length && <p className="empty">Сотрудники не найдены</p>}
      {rows.map((u) => (
        <button className="person" key={u.id} onClick={() => open(u.id)}>
          <span>
            {fullName(u)}
            <small>
              {label[u.role]} · {u.login}
            </small>
          </span>
          <b>{percent(u)}</b>
          <ChevronRight size={17} />
        </button>
      ))}
    </div>
  )
}

function Card({
  data,
  rows,
  back,
  open,
  refresh,
}: {
  data: Detail
  rows: Employee[]
  back: () => void
  open: (id: string) => void
  refresh: () => void
}) {
  const [menu, show] = useState(false)
  const group = data.role === 'mentor'
  const mentor = rows.find((m) => m.id === data.mentor_id)
  return (
    <>
      <div className="row">
        <button className="clear-button" onClick={back}>
          <ChevronLeft size={17} />
          Назад
        </button>
        <button className="square" aria-label="Управление сотрудником" onClick={() => show(true)}>
          <Ellipsis size={22} />
        </button>
      </div>
      <div className="profile">
        <h2>{fullName(data)}</h2>
        <p>
          {label[data.role]} · {data.login}
        </p>
        <p>
          {group
            ? 'Закреплено учеников — ' + data.members
            : 'Наставник — ' + (mentor ? fullName(mentor) + ' · ' + mentor.login : 'Не назначен')}
        </p>
        <Statistics data={data} group={group} detail={!group} />
      </div>
      {group && (
        <>
          <h3 className="subheading">Ученики</h3>
          {data.students.length ? (
            <People rows={data.students} open={open} />
          ) : (
            <p className="empty">Нет закреплённых учеников</p>
          )}
        </>
      )}
      {menu && <Controls initial="menu" target={data} rows={rows} close={() => show(false)} done={refresh} />}
    </>
  )
}

function Restore({ y, children }: { y: number; children: ReactNode }) {
  useLayoutEffect(() => {
    window.scrollTo(0, y)
  }, [y])
  return children
}
function Directory() {
  const [query, search] = useState('')
  const [filter, choose] = useState('Все')
  const [creating, create] = useState(false)
  const [version, reload] = useState(0)
  const [stack, setStack] = useState<{ id: string; y: number }[]>([])
  const [scroll, restore] = useState(0)
  function open(id: string) {
    setStack([...stack, { id, y: window.scrollY }])
    restore(0)
    window.scrollTo(0, 0)
  }
  function back() {
    restore(stack.at(-1)?.y ?? 0)
    setStack(stack.slice(0, -1))
  }
  function refresh() {
    create(false)
    reload((v) => v + 1)
    setStack([])
    restore(0)
  }
  const id = stack.at(-1)?.id
  return (
    <section className="students directory">
      <Remote<Employee[]> key={version} path={base}>
        {(rows) => {
          if (id)
            return (
              <Remote<Detail> back={back} key={id} path={base + '/' + id}>
                {(data) => (
                  <Restore y={scroll}>
                    <Card data={data} rows={rows} back={back} open={open} refresh={refresh} />
                  </Restore>
                )}
              </Remote>
            )
          const tokens = query.toLocaleLowerCase('ru').trim().split(/\s+/)
          const result = rows.filter((u) => {
            const text = [u.name, u.surname, u.login].join(' ').toLocaleLowerCase('ru')
            return (
              (filter === 'Все' || u.role === (filter === 'Стажёры' ? 'student' : 'mentor')) &&
              tokens.every((t) => text.includes(t))
            )
          })
          return (
            <Restore y={scroll}>
              <div className="row">
                <h1>Пользователи</h1>
                <button className="square" aria-label="Создать аккаунт" onClick={() => create(true)}>
                  <Plus size={22} />
                </button>
              </div>
              <label className="search">
                <Search size={18} />
                <input
                  aria-label="Поиск"
                  placeholder="Имя, фамилия или логин"
                  type="search"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <div className="segmented">
                {['Все', 'Стажёры', 'Наставники'].map((k) => (
                  <button key={k} aria-pressed={filter === k} onClick={() => choose(k)}>
                    {k}
                  </button>
                ))}
              </div>
              <People rows={result} open={open} />
              {creating && <Controls rows={rows} initial="create" close={() => create(false)} done={refresh} />}
            </Restore>
          )
        }}
      </Remote>
    </section>
  )
}
export function Admin({ user, logout, overview }: { user: User; logout: () => void; overview: boolean }) {
  return <div className="admin">{overview ? <Dashboard user={user} logout={logout} /> : <Directory />}</div>
}
