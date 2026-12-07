import { apiRequestWithSignal } from '../lib/api'

export const billingCommunicationEvents = [
    'payment.recorded',
    'payment_link.created',
    'payment_link.failed',
    'payment_link.expired',
] as const
export const patientEngagementEvents = [
    'appointment.confirmed',
    'appointment.reminder',
    'appointment.cancelled',
    'appointment.rescheduled',
    'task.reminder',
] as const
export type PatientEngagementEvent = typeof patientEngagementEvents[number]
export const communicationEvents = [
    ...billingCommunicationEvents,
    ...patientEngagementEvents,
] as const
export type CommunicationEvent = typeof communicationEvents[number]
export interface PatientContact {
    id: number
    channel: 'email' | 'sms'
    address: string
    role: 'patient' | 'billing_copy'
    authorized_events: CommunicationEvent[]
    verified_at: string | null
    revoked_at: string | null
}
export interface CommunicationDelivery {
    id: number
    channel: string
    status: string
    attempt_count?: number
    accepted_at?: string | null
    delivered_at?: string | null
    failure_reason?: string | null
}
export interface CommunicationHistoryEvent {
    id: number
    event: string
    patient_id?: number | null
    appointment_id?: number | null
    task_id?: number | null
    trigger?: string
    selection_status?: string
    created_at: string
    deliveries: CommunicationDelivery[]
}
export interface EngagementConsent {
    allowed: boolean
    reason: string
    status: string
    purpose: 'transactional' | 'clinical'
    scope: 'appointments' | 'follow_up'
    channel: 'email' | 'sms'
    version?: number | null
}
export interface CommunicationHistoryResult {
    events: CommunicationHistoryEvent[]
    meta?: Record<string, unknown>
}
export interface CommunicationHistoryPage<T> {
    data: T[]
    current_page?: number
    last_page?: number
    total?: number
}

const historyResult = (response: {
    data:
        | CommunicationHistoryEvent[]
        | CommunicationHistoryPage<CommunicationHistoryEvent>
    meta?: Record<string, unknown>
}): CommunicationHistoryResult => {
    const page = response.data
    if (Array.isArray(page)) return { events: page, meta: response.meta }
    return {
        events: Array.isArray(page?.data) ? page.data : [],
        meta: response.meta ?? ((page as unknown) as Record<string, unknown>),
    }
}
export const communicationRequest = <T>(
    tenantId: number,
    method: 'get' | 'post' | 'delete',
    url: string,
    data?: unknown,
    params?: object,
    signal?: AbortSignal,
) =>
    apiRequestWithSignal<T>(
        {
            method,
            url,
            data,
            params,
            headers: { 'X-Tenant-Id': tenantId },
            signal,
        },
        signal,
    )

export const getPatientCommunicationHistory = async (
    tenantId: number,
    patientId: number,
    page = 1,
    signal?: AbortSignal,
): Promise<CommunicationHistoryResult> => {
    const response = await communicationRequest<
        | CommunicationHistoryEvent[]
        | CommunicationHistoryPage<CommunicationHistoryEvent>
    >(
        tenantId,
        'get',
        `/api/patients/${patientId}/communications`,
        undefined,
        { page, per_page: 15 },
        signal,
    )
    return historyResult(response)
}

export const getAppointmentCommunicationHistory = async (
    tenantId: number,
    appointmentId: number,
    page = 1,
    signal?: AbortSignal,
): Promise<CommunicationHistoryResult> => {
    const response = await communicationRequest<
        | CommunicationHistoryEvent[]
        | CommunicationHistoryPage<CommunicationHistoryEvent>
    >(
        tenantId,
        'get',
        `/api/appointments/${appointmentId}/communications`,
        undefined,
        { page, per_page: 15 },
        signal,
    )
    return historyResult(response)
}

export const getEngagementConsent = async (
    tenantId: number,
    patientId: number,
    purpose: EngagementConsent['purpose'],
    scope: EngagementConsent['scope'],
    channel: EngagementConsent['channel'],
    signal?: AbortSignal,
): Promise<EngagementConsent> => {
    const response = await communicationRequest<{ consent: EngagementConsent }>(
        tenantId,
        'get',
        `/api/patients/${patientId}/communication-consents/current`,
        undefined,
        { purpose, scope, channel },
        signal,
    )
    return response.data.consent
}

export const deliveryLabels: Record<string, string> = {
    pending: 'Pending · delivery not confirmed',
    processing: 'Sending',
    retry: 'Pending retry · delivery not confirmed',
    accepted: 'Accepted · delivery not confirmed',
    delivered: 'Delivered',
    failed: 'Failed',
    suppressed: 'Suppressed',
    unknown: 'Unknown · investigate before retrying',
}

export const deliveryFailureLabels: Record<string, string> = {
    consent_missing: 'No consent is recorded for this channel.',
    consent_declined: 'Consent was declined.',
    consent_withdrawn: 'Consent was withdrawn.',
    consent_revoked: 'Consent was revoked.',
    notification_stale: 'The reminder was more than 24 hours late.',
    source_superseded: 'The appointment or follow-up changed before delivery.',
    contact_unverified: 'No verified patient contact was available.',
    contact_revoked: 'The patient contact was revoked.',
    provider_rejected: 'The delivery provider rejected the message.',
    provider_unavailable: 'The delivery provider was unavailable.',
    configuration_changed:
        'Clinic notification settings changed before delivery.',
}
