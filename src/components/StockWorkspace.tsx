import React, { FormEvent, useEffect, useState } from 'react'
import { useAuthSession } from '../context/AuthSessionContext'
import { normalizeAxiosError } from '../lib/api'
import { getInventoryPermissions } from '../lib/permissions'
import { getInventoryPage, InventoryView } from '../services/inventory'

const views = [
    {
        id: 'balances',
        title: 'Balances',
        columns: {
            item_id: 'Item ID',
            location_id: 'Location ID',
            lot_id: 'Lot ID',
            quantity: 'On hand',
        },
    },
    {
        id: 'items',
        title: 'Items',
        columns: {
            id: 'Item ID',
            sku: 'SKU',
            name: 'Item',
            base_unit: 'Base unit',
        },
    },
    {
        id: 'locations',
        title: 'Locations',
        columns: {
            id: 'Location ID',
            code: 'Code',
            name: 'Location',
        },
    },
    {
        id: 'lots',
        title: 'Lots',
        columns: {
            id: 'Lot ID',
            item_id: 'Item ID',
            code: 'Lot',
            expires_on: 'Expires',
        },
    },
    {
        id: 'movements',
        title: 'Movements',
        columns: {
            id: 'Movement ID',
            recorded_at: 'Recorded',
            item_id: 'Item ID',
            location_id: 'Location ID',
            lot_id: 'Lot ID',
            kind: 'Type',
            quantity_delta: 'Quantity change',
            reason: 'Reason',
            corrects_movement_id: 'Corrects',
        },
    },
] as const

const reports = [
    {
        id: 'reports/low-stock',
        title: 'Low stock',
        columns: {
            sku: 'SKU',
            name: 'Item',
            base_unit: 'Base unit',
            usable_quantity: 'Usable quantity',
        },
    },
    {
        id: 'reports/expiry',
        title: 'Lot expiry',
        columns: {
            sku: 'SKU',
            name: 'Item',
            location_code: 'Location',
            lot_code: 'Lot',
            expires_on: 'Expires',
            status: 'Status',
            physical_quantity: 'On hand',
            base_unit: 'Base unit',
        },
    },
] as const

type StockView = typeof views[number] | typeof reports[number]
type StockPage = Awaited<ReturnType<typeof getInventoryPage>>

const inputClass = 'mt-1 block w-full rounded-md border-clinic-line text-sm'
const buttonClass =
    'rounded-md border border-clinic-line px-3 py-2 text-sm font-semibold disabled:opacity-50'

function StockTable({ tenantId, view }: { tenantId: number; view: StockView }) {
    const isLowStock = view.id === 'reports/low-stock'
    const isExpiry = view.id === 'reports/expiry'
    const isReport = isLowStock || isExpiry
    const canFilterByItem = ['balances', 'lots', 'movements'].includes(view.id)
    const canFilterByLocation =
        isReport || ['balances', 'movements'].includes(view.id)
    const [query, setQuery] = useState<{
        page: number
        filters: Record<string, string>
    } | null>(isReport ? null : { page: 1, filters: {} })
    const [result, setResult] = useState<StockPage | null>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(!isReport)

    useEffect(() => {
        if (!query) return
        const controller = new AbortController()
        setLoading(true)
        setError('')
        getInventoryPage(
            tenantId,
            view.id,
            query.page,
            query.filters,
            controller.signal,
        )
            .then(page => {
                if (!controller.signal.aborted) setResult(page)
            })
            .catch(failure => {
                if (!controller.signal.aborted) {
                    const apiError = normalizeAxiosError(failure)
                    setError(
                        Object.values(apiError.errors).flat()[0] ||
                            apiError.message,
                    )
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false)
            })
        return () => controller.abort()
    }, [query, tenantId, view.id])

    const applyFilters = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        const filters: Record<string, string> = {}
        new FormData(event.currentTarget).forEach((value, key) => {
            if (typeof value === 'string' && value.trim())
                filters[key] = value.trim()
        })
        setQuery({ page: 1, filters })
    }

    const page = query?.page ?? 1
    const hasNext =
        result?.pagination?.hasMorePages === true ||
        page < (result?.pagination?.lastPage ?? 1)
    const changePage = (nextPage: number) => {
        if (query) setQuery({ ...query, page: nextPage })
    }
    const columns = Object.entries(view.columns) as Array<[string, string]>

    return (
        <section
            aria-label={view.title}
            className="space-y-4 rounded-lg border border-clinic-line bg-white p-4">
            {isReport && (
                <p className="text-sm text-clinic-muted">
                    {isLowStock
                        ? 'Find items at or below a quantity in their base unit. Expired lots are excluded.'
                        : 'Find expired lots and lots due to expire that still have stock on hand.'}
                </p>
            )}
            {(canFilterByItem || canFilterByLocation) && (
                <form
                    onSubmit={applyFilters}
                    className="flex flex-wrap items-end gap-3">
                    {canFilterByItem && (
                        <label className="text-sm font-medium">
                            Item ID
                            <input
                                name="item_id"
                                type="number"
                                min="1"
                                className={inputClass}
                            />
                        </label>
                    )}
                    {canFilterByLocation && (
                        <label className="text-sm font-medium">
                            Location ID
                            <input
                                name="location_id"
                                type="number"
                                min="1"
                                className={inputClass}
                            />
                        </label>
                    )}
                    {isLowStock && (
                        <label className="text-sm font-medium">
                            Threshold
                            <input
                                name="threshold"
                                inputMode="decimal"
                                defaultValue="0"
                                pattern="[0-9]+(\.[0-9]{1,6})?"
                                className={inputClass}
                            />
                        </label>
                    )}
                    {isExpiry && (
                        <label className="text-sm font-medium">
                            Days ahead
                            <input
                                name="days"
                                type="number"
                                min="0"
                                max="365"
                                defaultValue="30"
                                className={inputClass}
                            />
                        </label>
                    )}
                    <button
                        type="submit"
                        disabled={loading}
                        className={buttonClass}>
                        {isReport ? 'Run report' : 'Apply filters'}
                    </button>
                </form>
            )}
            {loading && (
                <p role="status" className="text-sm text-clinic-muted">
                    Loading stock records…
                </p>
            )}
            {error && !loading && (
                <div
                    role="alert"
                    className="flex flex-wrap items-center gap-3 text-sm text-rose-800">
                    {error}
                    <button
                        type="button"
                        className={buttonClass}
                        onClick={() => query && setQuery({ ...query })}>
                        Try again
                    </button>
                </div>
            )}
            {result && !loading && !error && (
                <>
                    {result.criteria && (
                        <p className="text-sm text-clinic-muted">
                            As of {result.criteria.as_of} UTC
                            {result.criteria.through &&
                                ` · Through ${result.criteria.through}`}
                            {result.criteria.threshold &&
                                ` · Threshold ${result.criteria.threshold}`}
                        </p>
                    )}
                    {result.records.length ? (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <caption className="sr-only">
                                    {view.title}
                                </caption>
                                <thead className="bg-clinic-canvas text-clinic-muted">
                                    <tr>
                                        {columns.map(([key, title]) => (
                                            <th
                                                key={key}
                                                scope="col"
                                                className="whitespace-nowrap px-3 py-2">
                                                {title}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.records.map(row => (
                                        <tr
                                            key={
                                                row.id ??
                                                [
                                                    row.item_id,
                                                    row.location_id,
                                                    row.lot_id,
                                                ].join('/')
                                            }
                                            className="border-b border-clinic-line">
                                            {columns.map(([key]) => (
                                                <td
                                                    key={key}
                                                    className="px-3 py-2">
                                                    {key === 'recorded_at' &&
                                                    row[key]
                                                        ? new Date(
                                                              row[key],
                                                          ).toLocaleString()
                                                        : row[key] ??
                                                          (key === 'lot_id'
                                                              ? 'Unbatched'
                                                              : '—')}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p role="status" className="text-sm text-clinic-muted">
                            No stock records match this view.
                        </p>
                    )}
                    {(page > 1 || hasNext) && (
                        <nav
                            aria-label="Stock pagination"
                            className="flex items-center gap-3 text-sm">
                            <button
                                type="button"
                                className={buttonClass}
                                disabled={page <= 1}
                                onClick={() => changePage(page - 1)}>
                                Previous
                            </button>
                            <span>Page {page}</span>
                            <button
                                type="button"
                                className={buttonClass}
                                disabled={!hasNext}
                                onClick={() => changePage(page + 1)}>
                                Next
                            </button>
                        </nav>
                    )}
                </>
            )}
        </section>
    )
}

export default function StockWorkspace() {
    const { user, currentTenant } = useAuthSession()
    const access = getInventoryPermissions(user)
    const [selected, setSelected] = useState<InventoryView>('balances')
    const available = [
        ...(access.view ? views : []),
        ...(access.reports ? reports : []),
    ]
    const active = available.find(view => view.id === selected) ?? available[0]

    if (!currentTenant || !active) return null

    return (
        <div className="space-y-4 p-4 sm:p-6">
            <h1 className="text-2xl font-extrabold text-clinic-ink">Stock</h1>
            <nav aria-label="Stock views" className="flex flex-wrap gap-2">
                {available.map(view => (
                    <button
                        key={view.id}
                        type="button"
                        aria-pressed={active.id === view.id}
                        className={`${buttonClass} ${
                            active.id === view.id
                                ? 'bg-clinic-blue text-white'
                                : 'bg-white text-clinic-ink'
                        }`}
                        onClick={() => setSelected(view.id)}>
                        {view.title}
                    </button>
                ))}
            </nav>
            <StockTable
                key={`${currentTenant.id}:${active.id}`}
                tenantId={currentTenant.id}
                view={active}
            />
        </div>
    )
}
