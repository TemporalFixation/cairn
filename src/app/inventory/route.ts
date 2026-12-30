import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { Building } from '@prisma/client'

// School year starts July 1
function yearStart() {
  const now = new Date()
  return new Date(now.getFullYear() - (now.getMonth() < 6 ? 1 : 0), 6, 1)
}

const scannedThisYear = () => ({ some: { eventType: 'Inventoried', createdAt: { gte: yearStart() } } })

// Quote every cell and stop spreadsheet apps from running cell text as a formula
const cell = (v: unknown) => {
  const s = String(v ?? '')
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = req.nextUrl.searchParams
  const roomId = q.get('roomId')

  if (q.get('format') === 'csv') {
    const building = q.get('building') as Building | null
    const assets = await prisma.asset.findMany({
      where: { deletedAt: null, ...(building ? { building } : {}), NOT: { events: scannedThisYear() } },
      include: { room: true },
      orderBy: [{ building: 'asc' }, { assetTag: 'asc' }],
    })
    const rows = [
      ['Asset Tag', 'Serial', 'Manufacturer', 'Model', 'Building', 'Room', 'Assigned To'],
      ...assets.map(a => [a.assetTag, a.serialNumber, a.manufacturer, a.model, a.building,
        a.room?.name, (a.assignedToPerson as any)?.name]),
    ]
    return new NextResponse(rows.map(r => r.map(cell).join(',')).join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="not-yet-scanned.csv"',
      },
    })
  }

  if (!roomId) return NextResponse.json({ assets: [] })
  const assets = await prisma.asset.findMany({
    where: { roomId, deletedAt: null },
    include: { events: { where: { eventType: 'Inventoried', createdAt: { gte: yearStart() } }, take: 1 } },
    orderBy: { assetTag: 'asc' },
  })
  return NextResponse.json({
    assets: assets.map(a => ({
      id: a.id, assetTag: a.assetTag, model: a.model, scanned: a.events.length > 0,
    })),
  })
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { tag, roomId, move } = await req.json()
  const code = String(tag ?? '').trim()
  if (!code || !roomId) return NextResponse.json({ error: 'Scan a tag and choose a room' }, { status: 400 })

  const room = await prisma.room.findUnique({ where: { id: roomId } })
  if (!room) return NextResponse.json({ error: 'Room not found' }, { status: 404 })

  const find = (where: object) =>
    prisma.asset.findFirst({ where: { ...where, deletedAt: null }, include: { room: true } })
  const asset =
    (await find({ assetTag: { equals: code, mode: 'insensitive' } })) ??
    (await find({ serialNumber: { equals: code, mode: 'insensitive' } })) ??
    (await find({ secondaryTags: { has: code } }))
  if (!asset) return NextResponse.json({ status: 'notFound', tag: code })

  const from = `${asset.building} ${asset.room?.name ?? '(no room)'}`
  const info = { assetTag: asset.assetTag, model: asset.model, from }
  const elsewhere = asset.roomId !== room.id
  if (elsewhere && !move) return NextResponse.json({ status: 'mismatch', ...info })

  await prisma.$transaction([
    ...(elsewhere
      ? [prisma.asset.update({ where: { id: asset.id }, data: { roomId: room.id, building: room.building } })]
      : []),
    prisma.assetEvent.create({
      data: {
        assetId: asset.id,
        eventType: 'Inventoried',
        performedBy: session.user?.name ?? session.user?.email ?? null,
        notes: elsewhere ? `Moved from ${from} to ${room.building} ${room.name}` : `Confirmed in ${room.building} ${room.name}`,
      },
    }),
  ])
  return NextResponse.json({ status: elsewhere ? 'moved' : 'confirmed', ...info })
}
