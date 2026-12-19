import { Sheet } from './Sheet'
import { useState, useEffect } from 'react'
import { ChevronRight, Plus, UserRound } from 'lucide-react'
import { categories } from './recipes'
import { api, type User } from './api'

type Count = { correct: number; total: number }
type Student = Pick<User, 'id' | 'name' | 'login'> & Count
export type Stats = Count & {
  members: number
  categories: (Count & { category: string })[]
  errors: { code: string; label: string; occurrences: number }[]
}
export const percent = (count?: Count) => (count?.total ? Math.round((100 * count.correct) / count.total) + '%' : '—')

export function Remote<T>({
  path,
  children,
  back,
}: {
  back?: () => void
  path: string
  children: (data: T) => React.ReactNode
}) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [version, retry] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    api<T>(path).then(
      (value) => {
        if (active) setData(value)
      },
      (e) => {
        if (active) setError(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [path, version])
  if (error)
    return (
      <>
        {back && (
          <button className="clear-button" onClick={back}>
            Назад
          </button>
        )}
        <p role="alert">{error}</p>
        <button className="clear-button" onClick={() => retry(version + 1)}>
          Повторить
        </button>
      </>
    )
  return data ? children(data) : <p role="status">Загрузка…</p>
}

export function Statistics({
  data,
  group = false,
  detail = false,
  overview = false,
  staff,
}: {
  data: Stats
  overview?: boolean
  staff?: React.ReactNode
  group?: boolean
  detail?: boolean
}) {
  return (
    <>
      <div className="stats">
        <h3>
          {overview ? 'Общая точность приготовления' : group ? 'Общая точность учеников' : 'Общая точность сборки'}
        </h3>
        {data.total ? (
          <>
            <strong>
              {Math.round((100 * data.correct) / data.total)}
              <small>%</small>
            </strong>
            <p>
              {data.correct}
              {overview ? '/' : ' из '}
              {data.total} верно
            </p>
          </>
        ) : (
          <p>{group && !data.members ? 'Пока нет учеников' : 'Пока нет попыток'}</p>
        )}
      </div>
      {staff}
      <div className="stats breakdown">
        <h3>
          {overview ? 'Распространённые ошибки' : 'Частые ошибки'}
          {group ? ' учеников' : ''}
        </h3>
        {data.errors.map((e) => (
          <p key={e.code}>
            {e.label}
            <b>{e.occurrences}</b>
          </p>
        ))}
        {!data.errors.length && <p>{data.total ? 'Ошибок нет' : 'Нет данных'}</p>}
      </div>
      {detail && (
        <div className="stats breakdown">
          <h3>Точность по категориям</h3>
          {Object.entries(categories).map(([id, c]) => (
            <p key={id}>
              {c.name}
              <b>{percent(data.categories.find((row) => row.category === id))}</b>
            </p>
          ))}
        </div>
      )}
    </>
  )
}

export function Profile({
  user,
  edit,
  logout,
  revision,
}: {
  user: User
  edit: () => void
  logout: () => void
  revision: number
}) {
  const mentor = user.role === 'mentor'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <section className="profile">
      <div className="profile-mark">
        <UserRound size={32} strokeWidth={1.4} />
      </div>
      <h2>
        {user.name} {user.surname}
      </h2>
      <p>
        {mentor ? 'Наставник' : 'Ученик'} · {user.login}
      </p>
      <button className="clear-button" onClick={edit} disabled={busy}>
        Изменить имя
      </button>
      <Remote<Stats & { cafe?: string }> key={revision} path="stats">
        {(data) => (
          <>
            {data.cafe && <p>{data.cafe}</p>}
            <Statistics data={data} group={mentor} />
          </>
        )}
      </Remote>
      <p role="alert">{error}</p>
      <button
        className="clear-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await api('logout', {})
            logout()
          } catch (e) {
            setError((e as Error).message)
            setBusy(false)
          }
        }}
      >
        Выйти
      </button>
    </section>
  )
}

export function Students() {
  const [path, setPath] = useState('students')
  const [version, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, confirm] = useState(false)
  const free = path === 'free'
  function open(next: string) {
    setError('')
    setPath(next)
    window.scrollTo(0, 0)
  }
  async function changeLink(endpoint: string) {
    setBusy(true)
    try {
      await api(endpoint, {})
      open('students')
    } catch (e) {
      setError((e as Error).message)
      refresh((v) => v + 1)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="students">
      {path === 'students' ? (
        <button className="primary add" onClick={() => open('free')}>
          <Plus size={19} />
          Добавить ученика
        </button>
      ) : (
        <button className="clear-button" disabled={busy} onClick={() => open('students')}>
          Назад
        </button>
      )}
      {free && <h2>Свободные ученики</h2>}
      <p role="alert">{error}</p>
      {path.startsWith('students/') ? (
        <Remote<Student & Stats> key={path} path={path}>
          {(s) => (
            <div className="profile">
              <h2>{s.name || 'Без имени'}</h2>
              <p>{s.login}</p>
              <Statistics data={s} detail />
              <button className="clear-button" disabled={busy} onClick={() => confirm(true)}>
                Открепить ученика
              </button>
              {confirming && (
                <div className="admin">
                  <Sheet title="Открепить ученика" close={() => confirm(false)}>
                    <p>Ученик будет откреплён от вас. Его аккаунт и результаты тренировок сохранятся</p>
                    <button
                      className="primary"
                      onClick={() => {
                        confirm(false)
                        void changeLink(path + '/detach')
                      }}
                    >
                      Открепить
                    </button>
                    <button className="clear-button" onClick={() => confirm(false)}>
                      Отмена
                    </button>
                  </Sheet>
                </div>
              )}
            </div>
          )}
        </Remote>
      ) : (
        <Remote<Student[]> key={path + version} path={path}>
          {(rows) => (
            <div className="recipe-list">
              {!rows.length && <p className="empty">{free ? 'Нет свободных учеников' : 'Пока нет учеников'}</p>}
              {rows.map((s) => {
                const identity = (
                  <span>
                    {s.name || 'Без имени'}
                    <small>{s.login}</small>
                  </span>
                )
                return free ? (
                  <div className="person" key={s.id}>
                    {identity}
                    <button disabled={busy} onClick={() => changeLink('students/' + s.id)}>
                      Добавить
                    </button>
                  </div>
                ) : (
                  <button key={s.id} className="person" onClick={() => open('students/' + s.id)}>
                    {identity}
                    <b>{percent(s)}</b>
                    <ChevronRight size={18} />
                  </button>
                )
              })}
            </div>
          )}
        </Remote>
      )}
    </section>
  )
}
