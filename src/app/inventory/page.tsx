'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BuildingRoomSelect } from '@/components/shared/BuildingRoomSelect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Row = { id: string; assetTag: string; model: string; scanned: boolean }

export default function InventoryPage() {
  const [building, setBuilding] = useState('')
  const [roomId, setRoomId] = useState('')
  const [tag, setTag] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<{ assetTag: string; model: string; from: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!roomId) return setRows([])
    const d = await (await fetch(`/api/inventory?roomId=${roomId}`)).json()
    setRows(d.assets ?? [])
  }, [roomId])

  useEffect(() => { setPending(null); setMessage(''); load() }, [load])

  async function scan(code: string, move = false) {
    setTag('')
    setPending(null)
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: code, roomId, move }),
      })
      const d = await res.json()
      if (!res.ok) setMessage(d.error)
      else if (d.status === 'notFound') setMessage(`❌ ${d.tag} is not in the system`)
      else if (d.status === 'mismatch') { setPending(d); setMessage('') }
      else { setMessage(`✅ ${d.assetTag} ${d.status}`); load() }
    } catch {
      setMessage(`⚠️ ${code} was NOT saved. Check the connection and scan it again.`)
    }
    input.current?.focus()
  }

  const done = rows.filter(r => r.scanned).length

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <h1 className="text-2xl font-semibold">Annual Inventory</h1>
      <BuildingRoomSelect buildingValue={building} roomValue={roomId} onBuildingChange={setBuilding} onRoomChange={setRoomId} />

      <form onSubmit={e => { e.preventDefault(); if (tag.trim()) scan(tag) }}>
        <Input ref={input} autoFocus value={tag} disabled={!roomId} onChange={e => setTag(e.target.value)}
          placeholder={roomId ? 'Scan asset tag' : 'Choose a room first'} />
      </form>

      <p role="status" className="font-medium">{message}</p>

      {pending && (
        <div className="rounded-md border border-yellow-500 p-4 space-y-3">
          <p>⚠️ <b>{pending.assetTag}</b> ({pending.model}) is listed in <b>{pending.from}</b>.</p>
          <div className="flex gap-2">
            <Button onClick={() => scan(pending.assetTag, true)}>Move it here</Button>
            <Button variant="outline" onClick={() => { setPending(null); input.current?.focus() }}>Skip</Button>
          </div>
        </div>
      )}

      {roomId && (
        <>
          <p className="text-sm text-muted-foreground">{done} of {rows.length} scanned this school year</p>
          <ul className="divide-y rounded-md border">
            {[...rows].sort((a, b) => Number(a.scanned) - Number(b.scanned)).map(r => (
              <li key={r.id} className="flex justify-between px-3 py-2 text-sm">
                <span><b>{r.assetTag}</b> {r.model}</span>
                <span>{r.scanned ? '✅' : 'Not scanned'}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <a className="inline-block text-sm underline" href={`/api/inventory?format=csv${building ? `&building=${building}` : ''}`}>
        Download not-yet-scanned list ({building || 'all buildings'})
      </a>
    </div>
  )
}
