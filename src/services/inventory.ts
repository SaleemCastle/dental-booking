import { apiRequestWithSignal, PaginationMeta } from '../lib/api'

export type InventoryView =
    | 'balances'
    | 'items'
    | 'locations'
    | 'lots'
    | 'movements'
    | 'reports/low-stock'
    | 'reports/expiry'
    | 'procurement/suppliers'
    | 'procurement/purchase-orders'
    | 'procurement/supplier-receipts'
    | 'procurement/supplier-invoices'
    | 'equipment'
    | `equipment/${number}/${'maintenance' | 'warranties'}`

export type StockValue = number | string | boolean | null
export type StockFields = Record<string, StockValue>
export type StockPayload = Record<string, StockValue | StockFields[]>
export type InventoryRecord = StockFields & { id?: number }
export type InventoryDetail = { id: number; lines?: StockFields[] } & Record<
    string,
    StockValue | StockFields[] | undefined
>

export const inventoryPath = (view: InventoryView) =>
    view === 'equipment' ||
    view.startsWith('equipment/') ||
    view.startsWith('procurement/')
        ? `/api/${view}`
        : `/api/inventory/${view}`

export const getInventoryPage = async (
    tenantId: number,
    view: InventoryView,
    page: number,
    filters: Record<string, string>,
    signal?: AbortSignal,
    perPage = 25,
) => {
    const response = await apiRequestWithSignal<InventoryRecord[]>(
        {
            method: 'get',
            url: inventoryPath(view),
            headers: { 'X-Tenant-Id': tenantId },
            params: { ...filters, page, per_page: perPage },
        },
        signal,
    )

    if (!Array.isArray(response.data)) {
        throw new Error('The stock records could not be read.')
    }

    return {
        records: response.data,
        pagination: response.meta?.pagination as PaginationMeta | undefined,
        criteria: response.meta?.criteria as
            | { as_of: string; threshold?: string; through?: string }
            | undefined,
    }
}

export const getInventoryDetail = async (
    tenantId: number,
    path: string,
    signal: AbortSignal,
) => {
    const { data } = await apiRequestWithSignal<InventoryDetail>(
        {
            method: 'get',
            url: path,
            headers: { 'X-Tenant-Id': tenantId },
        },
        signal,
    )
    if (!data || !Number.isSafeInteger(data.id)) {
        throw new Error('This stock record could not be read.')
    }
    return data
}

export const saveInventoryRecord = (
    tenantId: number,
    path: string,
    method: 'post' | 'patch' | 'put',
    data: StockPayload,
    idempotencyKey?: string,
) =>
    apiRequestWithSignal<unknown>({
        method,
        url: path,
        data,
        headers: {
            'X-Tenant-Id': tenantId,
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
    })
