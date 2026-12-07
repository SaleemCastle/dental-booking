import React, { FormEvent, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { useAuthSession } from '../context/AuthSessionContext'
import { getInventoryPermissions } from '../lib/permissions'
import {
    getInventoryDetail,
    getInventoryPage,
    inventoryPath,
    InventoryDetail,
    InventoryRecord,
    InventoryView,
    StockFields,
} from '../services/inventory'
import {
    StockAction,
    StockForm,
    stockButton,
    stockErrors,
} from './stock/StockForm'
import {
    correction,
    createActions,
    editDraft,
    editEquipment,
    editSupplier,
    equipmentHistoryAction,
    StockAccess,
} from './stock/stockActions'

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
            supplier_receipt_id: 'Supplier receipt',
        },
    },
    {
        id: 'procurement/suppliers',
        title: 'Suppliers',
        columns: {
            id: 'Supplier ID',
            code: 'Code',
            name: 'Supplier',
            email: 'Email',
            phone: 'Phone',
            active: 'Active',
        },
    },
    {
        id: 'procurement/purchase-orders',
        title: 'Purchase order drafts',
        columns: {
            id: 'Draft ID',
            supplier_id: 'Supplier ID',
            status: 'Status',
            version: 'Version',
            created_at: 'Created',
        },
    },
    {
        id: 'procurement/supplier-receipts',
        title: 'Supplier receipts',
        columns: {
            id: 'Receipt ID',
            supplier_id: 'Supplier ID',
            reference: 'Delivery reference',
            received_on: 'Received',
            recorded_at: 'Recorded',
        },
    },
    {
        id: 'procurement/supplier-invoices',
        title: 'Supplier invoice register',
        columns: {
            id: 'Invoice ID',
            supplier_id: 'Supplier ID',
            invoice_number: 'Invoice number',
            invoice_date: 'Invoice date',
            due_on: 'Reported due date',
            reported_total: 'Reported total',
            currency: 'Currency',
        },
    },
    {
        id: 'equipment',
        title: 'Equipment',
        columns: {
            id: 'Equipment ID',
            asset_tag: 'Asset tag',
            name: 'Equipment',
            status: 'Status',
            serial_number: 'Serial number',
            location_label: 'Location',
            version: 'Version',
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

type StockView = {
    id: InventoryView
    title: string
    columns: Record<string, string>
}
type StockPage = Awaited<ReturnType<typeof getInventoryPage>>

const inputClass = 'mt-1 block w-full rounded-md border-clinic-line text-sm'
const buttonClass = stockButton

const formatValue = (key: string, value: StockFields[string]) => {
    if (value == null) return key === 'lot_id' ? 'Unbatched' : '—'
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    if (typeof value === 'string' && key.endsWith('_at'))
        return new Date(value).toLocaleString()
    if (key === 'status') return String(value).replace(/_/g, ' ')
    return value
}

const usesDetails = (view: InventoryView) =>
    view === 'equipment' ||
    [
        'procurement/purchase-orders',
        'procurement/supplier-receipts',
        'procurement/supplier-invoices',
    ].includes(view)

function StockTable({
    tenantId,
    view,
    canRead,
    access,
    lookups,
    actions,
    notificationRecordId,
}: {
    tenantId: number
    view: StockView
    canRead: boolean
    access: StockAccess
    lookups: InventoryView[]
    actions: StockAction[]
    notificationRecordId?: number
}) {
    const isLowStock = view.id === 'reports/low-stock'
    const isExpiry = view.id === 'reports/expiry'
    const isReport = isLowStock || isExpiry
    const canFilterByItem = ['balances', 'lots', 'movements'].includes(view.id)
    const canFilterByLocation =
        isReport || ['balances', 'movements'].includes(view.id)
    const canFilterByLot = ['balances', 'movements'].includes(view.id)
    const canFilterBySupplier =
        view.id.startsWith('procurement/') &&
        view.id !== 'procurement/suppliers'
    const canFilterStatus = view.id === 'equipment'
    const initialFilters =
        notificationRecordId && view.id === 'reports/low-stock'
            ? { item_id: String(notificationRecordId) }
            : notificationRecordId && view.id === 'reports/expiry'
            ? { lot_id: String(notificationRecordId) }
            : notificationRecordId && view.id === 'procurement/suppliers'
            ? { id: String(notificationRecordId) }
            : {}
    const [query, setQuery] = useState<{
        page: number
        filters: Record<string, string>
    } | null>(
        isReport && !Object.keys(initialFilters).length
            ? null
            : { page: 1, filters: initialFilters },
    )
    const [result, setResult] = useState<StockPage | null>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(canRead && !isReport)
    const [selected, setSelected] = useState<InventoryRecord | null>(
        notificationRecordId && usesDetails(view.id)
            ? { id: notificationRecordId }
            : null,
    )

    useEffect(() => {
        if (!query || !canRead) return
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
                    setError(stockErrors(failure).join(' '))
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false)
            })
        return () => controller.abort()
    }, [canRead, query, tenantId, view.id])

    const applyFilters = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        const filters: Record<string, string> = {}
        new FormData(event.currentTarget).forEach((value, key) => {
            if (typeof value === 'string' && value.trim())
                filters[key] = value.trim()
        })
        setSelected(null)
        setQuery({ page: 1, filters })
    }

    const page = query?.page ?? 1
    const hasNext =
        result?.pagination?.hasMorePages === true ||
        page < (result?.pagination?.lastPage ?? 1)
    const changePage = (nextPage: number) => {
        setSelected(null)
        if (query) setQuery({ ...query, page: nextPage })
    }
    const reload = () => setQuery(current => current && { ...current })
    const columns = Object.entries(view.columns)
    const rowAction =
        (view.id === 'movements' && access.correctMovements) ||
        (view.id === 'procurement/suppliers' && access.suppliersManage) ||
        usesDetails(view.id)
    const selectedId = selected?.id

    return (
        <section
            aria-label={view.title}
            className="space-y-4 rounded-lg border border-clinic-line bg-white p-4">
            {view.id === 'procurement/supplier-invoices' && (
                <p className="text-sm text-clinic-muted">
                    Nonposting supplier invoice register.
                </p>
            )}
            {actions.map(action => (
                <StockForm
                    key={action.title}
                    action={action}
                    tenantId={tenantId}
                    lookups={lookups}
                    onSaved={reload}
                />
            ))}
            {isReport && (
                <p className="text-sm text-clinic-muted">
                    {isLowStock
                        ? 'Find items at or below a quantity in their base unit. Expired lots are excluded.'
                        : 'Find expired lots and lots due to expire that still have stock on hand.'}
                </p>
            )}
            {canRead &&
                (canFilterByItem ||
                    canFilterByLocation ||
                    canFilterBySupplier ||
                    canFilterStatus) && (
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
                        {canFilterByLot && (
                            <label className="text-sm font-medium">
                                Lot ID
                                <input
                                    name="lot_id"
                                    type="number"
                                    min="1"
                                    className={inputClass}
                                />
                            </label>
                        )}
                        {canFilterBySupplier && (
                            <label className="text-sm font-medium">
                                Supplier ID
                                <input
                                    name="supplier_id"
                                    type="number"
                                    min="1"
                                    className={inputClass}
                                />
                            </label>
                        )}
                        {canFilterStatus && (
                            <label className="text-sm font-medium">
                                Status
                                <select name="status" className={inputClass}>
                                    <option value="">Any status</option>
                                    <option value="active">Active</option>
                                    <option value="out_of_service">
                                        Out of service
                                    </option>
                                    <option value="retired">Retired</option>
                                </select>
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
                                        {rowAction && (
                                            <th
                                                scope="col"
                                                className="px-3 py-2">
                                                Action
                                            </th>
                                        )}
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
                                                    {formatValue(key, row[key])}
                                                </td>
                                            ))}
                                            {rowAction && (
                                                <td className="px-3 py-2">
                                                    {row.id &&
                                                        row.kind !==
                                                            'correction' && (
                                                            <button
                                                                type="button"
                                                                className={
                                                                    buttonClass
                                                                }
                                                                aria-pressed={
                                                                    selectedId ===
                                                                    row.id
                                                                }
                                                                onClick={() =>
                                                                    setSelected(
                                                                        row,
                                                                    )
                                                                }>
                                                                {usesDetails(
                                                                    view.id,
                                                                )
                                                                    ? 'Open'
                                                                    : view.id ===
                                                                      'movements'
                                                                    ? 'Correct'
                                                                    : 'Edit'}{' '}
                                                                #{row.id}
                                                            </button>
                                                        )}
                                                </td>
                                            )}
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
            {selected && selectedId && (
                <div
                    key={selectedId}
                    className="space-y-3 rounded border border-clinic-line p-3">
                    <button
                        type="button"
                        className={buttonClass}
                        onClick={() => setSelected(null)}>
                        Close record #{selectedId}
                    </button>
                    {view.id === 'movements' && access.correctMovements && (
                        <StockForm
                            action={correction(selectedId)}
                            tenantId={tenantId}
                            lookups={lookups}
                            onSaved={reload}
                        />
                    )}
                    {view.id === 'procurement/suppliers' &&
                        access.suppliersManage && (
                            <StockForm
                                action={editSupplier({
                                    ...selected,
                                    id: selectedId,
                                })}
                                tenantId={tenantId}
                                lookups={lookups}
                                onSaved={() => {
                                    setSelected(null)
                                    reload()
                                }}
                            />
                        )}
                    {usesDetails(view.id) && (
                        <StockDetailPanel
                            view={view}
                            id={selectedId}
                            tenantId={tenantId}
                            access={access}
                            lookups={lookups}
                            onSaved={reload}
                        />
                    )}
                </div>
            )}
        </section>
    )
}

const detailExtras: Record<string, string> = {
    supplier_receipt_id: 'Linked supplier receipt',
    notes: 'Notes',
    recorded_by_user_id: 'Recorded by',
    recorded_at: 'Recorded',
}
const lineColumns: Record<string, string> = {
    item_id: 'Item ID',
    location_id: 'Location ID',
    lot_id: 'Lot ID',
    lot_code: 'Lot code',
    expires_on: 'Expiry',
    quantity: 'Quantity',
    movement_id: 'Movement ID',
}
const historyViews = {
    maintenance: {
        title: 'Maintenance history',
        columns: {
            performed_on: 'Performed on',
            next_due_on: 'Next due',
            provider: 'Provider',
            reference: 'Reference',
            details: 'Details',
            recorded_at: 'Recorded',
        },
    },
    warranties: {
        title: 'Warranty history',
        columns: {
            starts_on: 'Starts on',
            ends_on: 'Ends on',
            provider: 'Provider',
            reference: 'Reference',
            details: 'Details',
            recorded_at: 'Recorded',
        },
    },
}

function RecordFields({
    row,
    columns,
}: {
    row: InventoryDetail | StockFields
    columns: Record<string, string>
}) {
    return (
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
            {Object.entries(columns).map(([key, label]) => {
                const value = row[key]
                if (value === undefined || Array.isArray(value)) return null
                return (
                    <div key={key}>
                        <dt className="font-semibold text-clinic-muted">
                            {label}
                        </dt>
                        <dd>{formatValue(key, value)}</dd>
                    </div>
                )
            })}
        </dl>
    )
}

function StockDetailPanel({
    tenantId,
    view,
    id,
    access,
    lookups,
    onSaved,
}: {
    tenantId: number
    view: StockView
    id: number
    access: StockAccess
    lookups: InventoryView[]
    onSaved: () => void
}) {
    const [detail, setDetail] = useState<InventoryDetail | null>(null)
    const [error, setError] = useState('')
    const [revision, setRevision] = useState(0)
    useEffect(() => {
        const controller = new AbortController()
        setDetail(null)
        setError('')
        getInventoryDetail(
            tenantId,
            `${inventoryPath(view.id)}/${id}`,
            controller.signal,
        )
            .then(data => {
                if (!controller.signal.aborted) setDetail(data)
            })
            .catch(failure => {
                if (!controller.signal.aborted)
                    setError(stockErrors(failure).join(' '))
            })
        return () => controller.abort()
    }, [id, revision, tenantId, view.id])

    const refresh = () => {
        setRevision(current => current + 1)
        onSaved()
    }
    const action =
        detail &&
        (view.id === 'equipment' && access.equipmentManage
            ? editEquipment(detail)
            : view.id === 'procurement/purchase-orders' && access.ordersManage
            ? editDraft(detail)
            : null)

    if (error)
        return (
            <div role="alert" className="space-y-2 text-sm text-rose-800">
                <p>{error}</p>
                <button type="button" className={buttonClass} onClick={refresh}>
                    Try again
                </button>
            </div>
        )
    if (!detail)
        return (
            <p role="status" className="text-sm text-clinic-muted">
                Loading record…
            </p>
        )
    return (
        <div className="space-y-4">
            <RecordFields
                row={detail}
                columns={{ ...view.columns, ...detailExtras }}
            />
            {detail.lines && (
                <section aria-label="Recorded lines" className="space-y-2">
                    <h3 className="font-semibold">Recorded lines</h3>
                    {detail.lines.map((line, index) => (
                        <div
                            key={index}
                            className="rounded border border-clinic-line p-3">
                            <RecordFields row={line} columns={lineColumns} />
                        </div>
                    ))}
                </section>
            )}
            {action && (
                <div className="space-y-2">
                    <button
                        type="button"
                        className={buttonClass}
                        onClick={refresh}>
                        Reload record
                    </button>
                    <StockForm
                        action={action}
                        tenantId={tenantId}
                        lookups={lookups}
                        onSaved={refresh}
                    />
                </div>
            )}
            {view.id === 'equipment' &&
                (['maintenance', 'warranties'] as const).map(kind => (
                    <div key={kind} className="space-y-2">
                        <h3 className="font-semibold">
                            {historyViews[kind].title}
                        </h3>
                        <StockTable
                            tenantId={tenantId}
                            view={{
                                id: `equipment/${id}/${kind}`,
                                ...historyViews[kind],
                            }}
                            canRead={access.equipmentView}
                            access={access}
                            lookups={lookups}
                            actions={
                                access.equipmentHistory
                                    ? [equipmentHistoryAction(kind, id)]
                                    : []
                            }
                        />
                    </div>
                ))}
        </div>
    )
}

const canReadView = (view: InventoryView, access: StockAccess) => {
    switch (view) {
        case 'procurement/suppliers':
            return access.suppliersView
        case 'procurement/purchase-orders':
            return access.ordersView
        case 'procurement/supplier-receipts':
            return access.receiptsView
        case 'procurement/supplier-invoices':
            return access.invoicesView
        case 'equipment':
            return access.equipmentView
        case 'reports/low-stock':
        case 'reports/expiry':
            return access.reports
        default:
            return access.view
    }
}

export default function StockWorkspace() {
    const router = useRouter()
    const { user, currentTenant } = useAuthSession()
    const access = getInventoryPermissions(user)
    const [selected, setSelected] = useState<InventoryView>('balances')
    const notificationView =
        typeof router.query.notificationView === 'string' &&
        [...views, ...reports].some(
            view => view.id === router.query.notificationView,
        )
            ? (router.query.notificationView as InventoryView)
            : undefined
    const notificationRecordId =
        typeof router.query.notificationRecordId === 'string' &&
        /^[1-9]\d*$/.test(router.query.notificationRecordId) &&
        Number.isSafeInteger(Number(router.query.notificationRecordId))
            ? Number(router.query.notificationRecordId)
            : undefined
    const available = [...views, ...reports]
        .map(view => ({
            view,
            canRead: canReadView(view.id, access),
            actions: createActions(view.id, access),
        }))
        .filter(entry => entry.canRead || entry.actions.length > 0)
    const active =
        available.find(entry => entry.view.id === selected) ?? available[0]
    const lookups = views
        .map(view => view.id)
        .filter(id => canReadView(id, access))

    useEffect(() => {
        if (
            router.isReady &&
            notificationView &&
            canReadView(notificationView, access)
        )
            setSelected(notificationView)
    }, [
        access,
        notificationView,
        router.isReady,
        currentTenant?.id,
        user?.permissions,
    ])

    if (!currentTenant || !active) return null

    return (
        <div className="space-y-4 p-4 sm:p-6">
            <h1 className="text-2xl font-extrabold text-clinic-ink">Stock</h1>
            <nav aria-label="Stock views" className="flex flex-wrap gap-2">
                {available.map(({ view }) => (
                    <button
                        key={view.id}
                        type="button"
                        aria-pressed={active.view.id === view.id}
                        className={`${buttonClass} ${
                            active.view.id === view.id
                                ? 'bg-clinic-blue text-white'
                                : 'bg-white text-clinic-ink'
                        }`}
                        onClick={() => setSelected(view.id)}>
                        {view.title}
                    </button>
                ))}
            </nav>
            <StockTable
                key={`${currentTenant.id}:${active.view.id}:${
                    notificationView === active.view.id
                        ? notificationRecordId ?? ''
                        : ''
                }`}
                tenantId={currentTenant.id}
                view={active.view}
                canRead={active.canRead}
                access={access}
                lookups={lookups}
                actions={active.actions}
                notificationRecordId={
                    notificationView === active.view.id
                        ? notificationRecordId
                        : undefined
                }
            />
        </div>
    )
}
