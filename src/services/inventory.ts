import { apiRequestWithSignal, PaginationMeta } from '../lib/api'

export type InventoryView =
    | 'balances'
    | 'items'
    | 'locations'
    | 'lots'
    | 'movements'
    | 'reports/low-stock'
    | 'reports/expiry'

export interface InventoryRecord {
    [field: string]: number | string | null
}

export const getInventoryPage = async (
    tenantId: number,
    view: InventoryView,
    page: number,
    filters: Record<string, string>,
    signal: AbortSignal,
) => {
    const response = await apiRequestWithSignal<InventoryRecord[]>(
        {
            method: 'get',
            url: `/api/inventory/${view}`,
            headers: { 'X-Tenant-Id': tenantId },
            params: { ...filters, page, per_page: 25 },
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
