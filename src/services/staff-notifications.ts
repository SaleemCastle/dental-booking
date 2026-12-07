import { apiRequestWithSignal } from '../lib/api'
import {
    getInventoryDetail,
    getInventoryPage,
    InventoryView,
} from './inventory'
import { insuranceApi } from './insurance'

export type NotificationFilter = 'all' | 'unread'

export const staffNotificationEvents = [
    'appointment.activity',
    'message.received',
    'task.assigned',
    'task.reassigned',
    'task.due_date_changed',
    'inventory.low_stock',
    'inventory.lot_expiring',
    'procurement.supplier_created',
    'procurement.supplier_status_changed',
    'procurement.purchase_order_created',
    'procurement.purchase_order_replaced',
    'procurement.supplier_receipt_recorded',
    'procurement.supplier_invoice_recorded',
    'insurance.prior_authorization_status_changed',
    'insurance.claim_status_changed',
] as const

export type StaffNotificationEvent = typeof staffNotificationEvents[number]

export interface StaffNotificationPreference {
    event: StaffNotificationEvent
    channel: 'in_app'
    enabled: boolean
}

export const staffNotificationPreferenceLabels: Record<
    StaffNotificationEvent,
    string
> = {
    'appointment.activity': 'Appointment activity',
    'message.received': 'New internal messages',
    'task.assigned': 'Tasks assigned to me',
    'task.reassigned': 'Tasks reassigned to me',
    'task.due_date_changed': 'Task due dates changed',
    'inventory.low_stock': 'Low stock alerts',
    'inventory.lot_expiring': 'Inventory lots nearing expiry',
    'procurement.supplier_created': 'New suppliers',
    'procurement.supplier_status_changed': 'Supplier status changes',
    'procurement.purchase_order_created': 'Purchase orders created',
    'procurement.purchase_order_replaced': 'Purchase orders updated',
    'procurement.supplier_receipt_recorded': 'Supplier receipts recorded',
    'procurement.supplier_invoice_recorded': 'Supplier invoices recorded',
    'insurance.prior_authorization_status_changed':
        'Prior authorization status changes',
    'insurance.claim_status_changed': 'Insurance claim status changes',
}

export interface StaffNotification {
    id: number
    type: string
    target: { kind: string; id: number; href?: string }
    created_at: string
    read_at: string | null
}

export type OperationalNotificationKind =
    | 'inventory_item'
    | 'inventory_lot'
    | 'supplier'
    | 'purchase_order'
    | 'supplier_receipt'
    | 'supplier_invoice'
    | 'prior_authorization'
    | 'insurance_claim'

export interface OperationalNotificationTarget {
    kind: OperationalNotificationKind
    id: number
    href: string
    type: string
    patientId?: number
}

export type StaffNotificationTarget =
    | { kind: 'appointment'; id: number }
    | { kind: 'conversation_thread'; id: number }
    | { kind: 'task'; id: number }
    | OperationalNotificationTarget

const operationalContracts: Record<
    string,
    {
        kind: OperationalNotificationKind
        href: (id: number, patientId?: number) => string
    }
> = {
    'inventory.low_stock': {
        kind: 'inventory_item',
        href: id => `/api/inventory/reports/low-stock?item_id=${id}`,
    },
    'inventory.lot_expiring': {
        kind: 'inventory_lot',
        href: id => `/api/inventory/reports/expiry?lot_id=${id}`,
    },
    'procurement.supplier_created': {
        kind: 'supplier',
        href: id => `/api/procurement/suppliers?id=${id}`,
    },
    'procurement.supplier_status_changed': {
        kind: 'supplier',
        href: id => `/api/procurement/suppliers?id=${id}`,
    },
    'procurement.purchase_order_created': {
        kind: 'purchase_order',
        href: id => `/api/procurement/purchase-orders/${id}`,
    },
    'procurement.purchase_order_replaced': {
        kind: 'purchase_order',
        href: id => `/api/procurement/purchase-orders/${id}`,
    },
    'procurement.supplier_receipt_recorded': {
        kind: 'supplier_receipt',
        href: id => `/api/procurement/supplier-receipts/${id}`,
    },
    'procurement.supplier_invoice_recorded': {
        kind: 'supplier_invoice',
        href: id => `/api/procurement/supplier-invoices/${id}`,
    },
    'insurance.prior_authorization_status_changed': {
        kind: 'prior_authorization',
        href: (id, patientId) =>
            `/api/patients/${patientId}/insurance-prior-authorizations/${id}`,
    },
    'insurance.claim_status_changed': {
        kind: 'insurance_claim',
        href: (id, patientId) =>
            `/api/patients/${patientId}/insurance-claims/${id}`,
    },
}

const positiveId = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export const getStaffNotificationTarget = (
    notification: StaffNotification,
): StaffNotificationTarget | null => {
    const { kind, id, href } = notification.target ?? {}
    if (!positiveId(id)) return null
    if (notification.type === 'appointment.activity' && kind === 'appointment')
        return { kind, id }
    if (
        notification.type === 'message.received' &&
        kind === 'conversation_thread'
    )
        return { kind, id }
    if (
        ['task.assigned', 'task.reassigned', 'task.due_date_changed'].includes(
            notification.type,
        ) &&
        kind === 'task'
    )
        return { kind, id }
    const contract = operationalContracts[notification.type]
    if (!contract || contract.kind !== kind || typeof href !== 'string')
        return null
    let patientId: number | undefined
    if (kind === 'prior_authorization' || kind === 'insurance_claim') {
        const matcher =
            kind === 'prior_authorization'
                ? /^\/api\/patients\/([1-9]\d*)\/insurance-prior-authorizations\/[1-9]\d*$/
                : /^\/api\/patients\/([1-9]\d*)\/insurance-claims\/[1-9]\d*$/
        const match = matcher.exec(href)
        if (!match) return null
        patientId = Number(match[1])
        if (!positiveId(patientId)) return null
    }
    if (href !== contract.href(id, patientId)) return null
    return {
        kind: contract.kind,
        id,
        href,
        type: notification.type,
        ...(patientId ? { patientId } : {}),
    }
}

export const operationalNotificationLabels: Record<string, string> = {
    'inventory.low_stock': 'Low-stock inventory alert',
    'inventory.lot_expiring': 'Inventory expiry alert',
    'procurement.supplier_created': 'Supplier created',
    'procurement.supplier_status_changed': 'Supplier status changed',
    'procurement.purchase_order_created': 'Purchase order draft created',
    'procurement.purchase_order_replaced': 'Purchase order draft updated',
    'procurement.supplier_receipt_recorded': 'Supplier receipt recorded',
    'procurement.supplier_invoice_recorded': 'Supplier invoice recorded',
    'insurance.prior_authorization_status_changed':
        'Prior authorization status changed',
    'insurance.claim_status_changed': 'Insurance claim status changed',
}

export const getOperationalWorkspaceRoute = (
    target: StaffNotificationTarget,
): { pathname: string; query: Record<string, string> } | null => {
    if (!('type' in target)) return null
    if (!operationalNotificationLabels[target.type]) return null
    if (
        target.kind === 'prior_authorization' ||
        target.kind === 'insurance_claim'
    ) {
        if (!target.patientId) return null
        return {
            pathname: '/',
            query: {
                tab: 'patient_list',
                notificationPatientId: String(target.patientId),
                notificationPatientTab: 'Insurance',
                notificationPatientSource: target.kind,
                notificationPatientRecordId: String(target.id),
            },
        }
    }
    const viewByKind: Record<string, InventoryView> = {
        inventory_item: 'reports/low-stock',
        inventory_lot: 'reports/expiry',
        supplier: 'procurement/suppliers',
        purchase_order: 'procurement/purchase-orders',
        supplier_receipt: 'procurement/supplier-receipts',
        supplier_invoice: 'procurement/supplier-invoices',
    }
    const view = viewByKind[target.kind]
    return view
        ? {
              pathname: '/',
              query: {
                  tab: 'stock',
                  notificationView: view,
                  notificationRecordId: String(target.id),
              },
          }
        : null
}

export const recheckOperationalNotificationTarget = async (
    clinicId: number,
    target: StaffNotificationTarget,
    signal: AbortSignal,
): Promise<boolean> => {
    if (!('type' in target)) return false
    const options = { tenantId: clinicId, signal }
    let candidates: Record<string, unknown>[] = []
    if (target.kind === 'inventory_item') {
        const page = await getInventoryPage(
            clinicId,
            'reports/low-stock',
            1,
            { item_id: String(target.id) },
            signal,
        )
        candidates = page.records as Record<string, unknown>[]
        return candidates.some(row => Number(row.item_id) === target.id)
    }
    if (target.kind === 'inventory_lot') {
        const page = await getInventoryPage(
            clinicId,
            'reports/expiry',
            1,
            { lot_id: String(target.id) },
            signal,
        )
        candidates = page.records as Record<string, unknown>[]
        return candidates.some(row => Number(row.lot_id) === target.id)
    }
    if (target.kind === 'supplier') {
        const page = await getInventoryPage(
            clinicId,
            'procurement/suppliers',
            1,
            { id: String(target.id) },
            signal,
        )
        candidates = page.records as Record<string, unknown>[]
        return candidates.some(row => Number(row.id) === target.id)
    }
    if (
        target.kind === 'purchase_order' ||
        target.kind === 'supplier_receipt' ||
        target.kind === 'supplier_invoice'
    ) {
        const detail = await getInventoryDetail(clinicId, target.href, signal)
        return detail.id === target.id
    }
    if (target.kind === 'prior_authorization' && target.patientId) {
        const value = await insuranceApi.authorizations.show(
            options,
            target.patientId,
            target.id,
        )
        return value.id === target.id
    }
    if (target.kind === 'insurance_claim' && target.patientId) {
        const value = await insuranceApi.claims.show(
            options,
            target.patientId,
            target.id,
        )
        return value.id === target.id
    }
    return false
}

interface NotificationPagination {
    currentPage: number
    lastPage: number
}

const path = '/api/staff-notifications'

const isPreference = (value: unknown): value is StaffNotificationPreference => {
    if (!value || typeof value !== 'object') return false
    const preference = value as Partial<StaffNotificationPreference>
    return (
        staffNotificationEvents.includes(
            preference.event as StaffNotificationEvent,
        ) &&
        preference.channel === 'in_app' &&
        typeof preference.enabled === 'boolean'
    )
}

export const getStaffNotificationPreferences = async (
    clinicId: number,
    signal: AbortSignal,
): Promise<StaffNotificationPreference[]> => {
    const response = await apiRequestWithSignal<{ preferences: unknown }>(
        {
            method: 'get',
            url: `${path}/preferences`,
            headers: { 'X-Tenant-Id': clinicId },
        },
        signal,
    )
    const preferences = response.data?.preferences
    if (
        !Array.isArray(preferences) ||
        preferences.length !== staffNotificationEvents.length ||
        !preferences.every(isPreference) ||
        new Set(preferences.map(item => item.event)).size !==
            staffNotificationEvents.length
    )
        throw new Error('Invalid notification preferences.')
    return preferences as StaffNotificationPreference[]
}

export const updateStaffNotificationPreference = async (
    clinicId: number,
    preference: StaffNotificationPreference,
    signal: AbortSignal,
): Promise<StaffNotificationPreference> => {
    const response = await apiRequestWithSignal<{ preference: unknown }>(
        {
            method: 'put',
            url: `${path}/preferences`,
            headers: { 'X-Tenant-Id': clinicId },
            data: preference,
        },
        signal,
    )
    if (
        !isPreference(response.data?.preference) ||
        response.data.preference.event !== preference.event ||
        response.data.preference.enabled !== preference.enabled
    )
        throw new Error('Invalid notification preference response.')
    return response.data.preference
}

export const getStaffNotifications = async (
    clinicId: number,
    filter: NotificationFilter,
    page: number,
    signal: AbortSignal,
) => {
    const response = await apiRequestWithSignal<StaffNotification[]>(
        {
            method: 'get',
            url: path,
            headers: { 'X-Tenant-Id': clinicId },
            params: { filter, page, per_page: 50 },
        },
        signal,
    )
    const pagination = response.meta?.pagination as NotificationPagination
    if (
        !Array.isArray(response.data) ||
        !Number.isSafeInteger(pagination?.currentPage) ||
        !Number.isSafeInteger(pagination?.lastPage) ||
        pagination.currentPage < 1 ||
        pagination.lastPage < 1
    ) {
        throw new Error('Invalid notification page.')
    }
    return { records: response.data, pagination }
}

export const getStaffNotificationCount = async (
    clinicId: number,
    signal: AbortSignal,
) => {
    const { data } = await apiRequestWithSignal<{ unread_count: number }>(
        {
            method: 'get',
            url: `${path}/unread-count`,
            headers: { 'X-Tenant-Id': clinicId },
        },
        signal,
    )
    if (!Number.isSafeInteger(data?.unread_count) || data.unread_count < 0) {
        throw new Error('Invalid unread count.')
    }
    return data.unread_count
}

export const markStaffNotificationRead = (
    clinicId: number,
    id: number,
    signal: AbortSignal,
) =>
    apiRequestWithSignal<{ id: number; read_at: string }>(
        {
            method: 'post',
            url: `${path}/${id}/read`,
            headers: { 'X-Tenant-Id': clinicId },
        },
        signal,
    )

export const markAllStaffNotificationsRead = (
    clinicId: number,
    signal: AbortSignal,
) =>
    apiRequestWithSignal<{ marked_count: number; unread_count: number }>(
        {
            method: 'post',
            url: `${path}/read-all`,
            headers: { 'X-Tenant-Id': clinicId },
        },
        signal,
    )

export const getNotificationAppointmentId = (
    notification: StaffNotification,
) => {
    const target = getStaffNotificationTarget(notification)
    return target?.kind === 'appointment' ? target.id : null
}
