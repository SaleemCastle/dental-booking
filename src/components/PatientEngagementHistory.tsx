import React, { useState } from 'react'
import useSWR from 'swr'
import { useAuthSession } from '../context/AuthSessionContext'
import { normalizeAxiosError } from '../lib/api'
import { getUserPermissionSet } from '../lib/permissions'
import {
    CommunicationHistoryEvent,
    CommunicationHistoryResult,
    deliveryFailureLabels,
    deliveryLabels,
    getAppointmentCommunicationHistory,
    getPatientCommunicationHistory,
} from '../services/communications'
import { appointmentButtonClass as button } from './AppointmentDialog'

const eventLabels: Record<string, string> = {
    'appointment.confirmed': 'Appointment confirmation',
    'appointment.reminder': 'Appointment reminder',
    'appointment.cancelled': 'Appointment cancellation notice',
    'appointment.rescheduled': 'Appointment rescheduling notice',
    'task.reminder': 'Follow-up reminder',
}

const eventLabel = (event: CommunicationHistoryEvent) =>
    eventLabels[event.event] ?? 'Patient notification'

export default function PatientEngagementHistory({
    patientId,
    appointmentId,
}: {
    patientId?: number
    appointmentId?: number
}) {
    const { user, currentTenant } = useAuthSession()
    const [page, setPage] = useState(1)
    const permissions = getUserPermissionSet(user)
    const allowed = Boolean(
        currentTenant &&
            (getUserPermissionSet(user) as Set<string>).has(
                'messaging.history_view',
            ) &&
            (patientId
                ? permissions.has('patients.view')
                : permissions.has('appointments.view')),
    )
    const tenantId = currentTenant?.id
    const resourceId = patientId ?? appointmentId
    const resourceType = patientId ? 'patient' : 'appointment'
    const history = useSWR<CommunicationHistoryResult>(
        allowed && tenantId && resourceId
            ? [
                  'patient-engagement-history',
                  tenantId,
                  user,
                  resourceType,
                  resourceId,
                  page,
              ]
            : null,
        () =>
            patientId
                ? getPatientCommunicationHistory(tenantId, patientId, page)
                : getAppointmentCommunicationHistory(
                      tenantId,
                      appointmentId as number,
                      page,
                  ),
        { shouldRetryOnError: false },
    )
    const retry = () => void history.mutate().catch(() => undefined)
    const events = history.data?.events ?? []
    const meta = history.data?.meta
    const currentPage = Number(meta?.current_page ?? meta?.currentPage ?? page)
    const lastPage = Number(meta?.last_page ?? meta?.lastPage ?? 1)
    const error = history.error ? normalizeAxiosError(history.error) : null

    return (
        <section
            aria-label="Patient engagement delivery history"
            className="space-y-3 border-t border-clinic-line pt-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="font-extrabold">
                        Patient notification history
                    </h3>
                    <p className="mt-1 text-sm text-clinic-muted">
                        Pending and provider-accepted messages are not confirmed
                        delivered. Contact details and message contents are not
                        shown here.
                    </p>
                </div>
                {allowed && (
                    <button
                        type="button"
                        className={button}
                        disabled={history.isValidating}
                        onClick={retry}>
                        Refresh history
                    </button>
                )}
            </div>
            {!allowed ? (
                <p role="status" className="text-sm text-clinic-muted">
                    You do not have permission to view patient notification
                    history.
                </p>
            ) : error ? (
                <div role="alert" className="text-sm text-red-700">
                    Notification history could not be loaded. {error.message}{' '}
                    <button
                        type="button"
                        className={button}
                        disabled={history.isValidating}
                        onClick={retry}>
                        Retry history
                    </button>
                </div>
            ) : !history.data ? (
                <p role="status" className="text-sm text-clinic-muted">
                    Loading notification history…
                </p>
            ) : events.length === 0 ? (
                <p className="text-sm text-clinic-muted">
                    No appointment or follow-up notifications are recorded.
                </p>
            ) : (
                <>
                    <ol
                        className="space-y-3"
                        aria-label="Notification delivery events">
                        {events.map(event => (
                            <li
                                key={event.id}
                                className="rounded-lg border border-clinic-line p-4">
                                <p className="font-semibold">
                                    {eventLabel(event)}
                                </p>
                                <p className="mt-1 text-sm text-clinic-muted">
                                    {event.created_at
                                        ? new Date(
                                              event.created_at,
                                          ).toLocaleString()
                                        : 'Time unavailable'}
                                    {event.task_id
                                        ? ` · Follow-up #${event.task_id}`
                                        : ''}
                                    {event.appointment_id
                                        ? ` · Appointment #${event.appointment_id}`
                                        : ''}
                                </p>
                                {event.selection_status && (
                                    <p className="mt-1 text-sm">
                                        Selection:{' '}
                                        {event.selection_status.replaceAll(
                                            '_',
                                            ' ',
                                        )}
                                    </p>
                                )}
                                {event.deliveries?.length ? (
                                    <ul className="mt-3 space-y-2">
                                        {event.deliveries.map(delivery => (
                                            <li
                                                key={delivery.id}
                                                className="rounded-md bg-clinic-canvas p-3 text-sm">
                                                <p className="font-semibold">
                                                    {(
                                                        delivery.channel ??
                                                        'Channel'
                                                    ).toUpperCase()}
                                                    :{' '}
                                                    {deliveryLabels[
                                                        delivery.status
                                                    ] ?? 'Status unavailable'}
                                                </p>
                                                <p className="text-clinic-muted">
                                                    Attempts:{' '}
                                                    {Number(
                                                        delivery.attempt_count ??
                                                            0,
                                                    )}
                                                </p>
                                                {delivery.failure_reason && (
                                                    <p
                                                        role="note"
                                                        className="text-clinic-muted">
                                                        {deliveryFailureLabels[
                                                            delivery
                                                                .failure_reason
                                                        ] ??
                                                            'A delivery reason was recorded.'}
                                                    </p>
                                                )}
                                                {delivery.accepted_at && (
                                                    <p className="text-clinic-muted">
                                                        Provider accepted:{' '}
                                                        {new Date(
                                                            delivery.accepted_at,
                                                        ).toLocaleString()}
                                                    </p>
                                                )}
                                                {delivery.delivered_at && (
                                                    <p className="text-clinic-muted">
                                                        Delivery confirmed:{' '}
                                                        {new Date(
                                                            delivery.delivered_at,
                                                        ).toLocaleString()}
                                                    </p>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="mt-2 text-sm text-clinic-muted">
                                        {event.selection_status ===
                                        'no_eligible_recipients'
                                            ? 'No eligible verified patient contact was available.'
                                            : 'No delivery records are available for this event.'}
                                    </p>
                                )}
                            </li>
                        ))}
                    </ol>
                    {lastPage > 1 && (
                        <div className="flex items-center justify-between gap-3">
                            <button
                                type="button"
                                className={button}
                                disabled={
                                    history.isValidating || currentPage <= 1
                                }
                                onClick={() => setPage(Math.max(1, page - 1))}>
                                Previous page
                            </button>
                            <span
                                aria-live="polite"
                                className="text-sm text-clinic-muted">
                                Page {currentPage} of {lastPage}
                            </span>
                            <button
                                type="button"
                                className={button}
                                disabled={
                                    history.isValidating ||
                                    currentPage >= lastPage
                                }
                                onClick={() => setPage(page + 1)}>
                                Next page
                            </button>
                        </div>
                    )}
                </>
            )}
        </section>
    )
}
