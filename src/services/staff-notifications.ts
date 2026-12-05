import { apiRequestWithSignal } from '../lib/api'

export type NotificationFilter = 'all' | 'unread'

export interface StaffNotification {
    id: number
    type: string
    target: { kind: string; id: number }
    created_at: string
    read_at: string | null
}

export type StaffNotificationTarget =
    | { kind: 'appointment'; id: number }
    | { kind: 'conversation_thread'; id: number }
    | { kind: 'task'; id: number }

export const getStaffNotificationTarget = (
    notification: StaffNotification,
): StaffNotificationTarget | null => {
    const { kind, id } = notification.target ?? {}
    if (!Number.isSafeInteger(id) || id <= 0) return null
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
    return null
}

interface NotificationPagination {
    currentPage: number
    lastPage: number
}

const path = '/api/staff-notifications'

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

export const getNotificationAppointmentId = (notification: StaffNotification) => {
    const target = getStaffNotificationTarget(notification)
    return target?.kind === 'appointment' ? target.id : null
}
