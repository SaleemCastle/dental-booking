import React, { FormEvent, useState } from 'react'
import useSWR from 'swr'
import { useAuthSession } from '../context/AuthSessionContext'
import { normalizeAxiosError } from '../lib/api'
import {
    communicationEvents,
    CommunicationEvent,
    communicationRequest,
    EngagementConsent,
    getEngagementConsent,
    patientEngagementEvents,
    PatientContact,
} from '../services/communications'
import {
    appointmentButtonClass as button,
    appointmentInputClass as input,
} from './AppointmentDialog'
import { ApiError } from '../lib/api'
import {
    getMessagingPermissions,
    getUserPermissionSet,
} from '../lib/permissions'

export default function PatientCommunicationContacts({
    patientId,
    canEdit,
}: {
    patientId: number
    canEdit: boolean
}) {
    const { currentTenant, user } = useAuthSession()
    const tenantId = currentTenant?.id
    const canView = getUserPermissionSet(user).has('patients.view')
    const canViewConsent = getMessagingPermissions(user).consentManage
    const [channel, setChannel] = useState<'email' | 'sms'>('email')
    const [role, setRole] = useState<'patient' | 'billing_copy'>('patient')
    const [address, setAddress] = useState('')
    const [events, setEvents] = useState<CommunicationEvent[]>([
        'appointment.confirmed',
        'appointment.reminder',
        'task.reminder',
    ])
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    const [verification, setVerification] = useState<number | null>(null)
    const [method, setMethod] = useState('in_person')
    const [attested, setAttested] = useState(false)
    const base = `/api/patients/${patientId}/contacts`
    const { data, error, mutate } = useSWR(
        tenantId && canView
            ? ['communication-contacts', tenantId, user, patientId]
            : null,
        () =>
            communicationRequest<{ contacts: PatientContact[] }>(
                tenantId,
                'get',
                base,
            ),
        { shouldRetryOnError: false },
    )
    const consentState = useSWR<EngagementConsent[], ApiError>(
        tenantId && canView && canViewConsent
            ? ['engagement-consent', tenantId, user, patientId]
            : null,
        async () =>
            Promise.all(
                (['email', 'sms'] as const).flatMap(channel => [
                    getEngagementConsent(
                        tenantId,
                        patientId,
                        'transactional',
                        'appointments',
                        channel,
                    ),
                    getEngagementConsent(
                        tenantId,
                        patientId,
                        'clinical',
                        'follow_up',
                        channel,
                    ),
                ]),
            ),
        { shouldRetryOnError: false },
    )
    const act = async (
        method: 'post' | 'delete',
        path: string,
        payload?: unknown,
    ) => {
        if (
            !canEdit ||
            busy ||
            !currentTenant ||
            currentTenant.id !== tenantId ||
            !canView
        )
            return
        const clinicAtStart = currentTenant.id
        setBusy(true)
        setMessage('')
        try {
            await communicationRequest(clinicAtStart, method, path, payload)
            if (currentTenant?.id !== clinicAtStart) return
            setAddress('')
            setVerification(null)
            setAttested(false)
            setMessage(
                'Contact updated. Existing communication events are not replayed.',
            )
            await mutate()
        } catch (err) {
            setMessage(normalizeAxiosError(err).message)
        } finally {
            setBusy(false)
        }
    }
    const create = (event: FormEvent) => {
        event.preventDefault()
        void act('post', base, {
            channel,
            address: address.trim(),
            role,
            authorized_events:
                role === 'patient'
                    ? events
                    : events.filter(
                          item =>
                              !patientEngagementEvents.includes(
                                  item as typeof patientEngagementEvents[number],
                              ),
                      ),
        })
    }
    const contacts = Array.isArray(data?.data?.contacts)
        ? data.data.contacts
        : []
    const eventLabel = (event: CommunicationEvent) =>
        ({
            'appointment.confirmed': 'Appointment confirmations',
            'appointment.reminder': 'Appointment reminders',
            'appointment.cancelled': 'Appointment cancellation notices',
            'appointment.rescheduled': 'Appointment rescheduling notices',
            'task.reminder': 'Follow-up reminders',
            'payment.recorded': 'Payment receipts',
            'payment_link.created': 'Payment links',
            'payment_link.failed': 'Failed payment links',
            'payment_link.expired': 'Expired payment links',
        }[event])
    return (
        <section
            aria-label="Patient communication contacts and status"
            className="space-y-4 rounded-xl border border-clinic-line bg-white p-5">
            <h3 className="font-extrabold">Patient communication contacts</h3>
            <p className="text-sm text-clinic-muted">
                Only verified, authorized contacts can receive enabled clinic
                events. Profile and emergency contact details are never used as
                fallbacks.
            </p>
            {message && <p role="status">{message}</p>}
            {!canView ? (
                <p role="alert">
                    You do not have permission to view patient contacts.
                </p>
            ) : null}
            {canView && canViewConsent && (
                <section
                    aria-label="Patient engagement consent status"
                    className="rounded-lg bg-clinic-canvas p-4">
                    <h4 className="font-bold">Patient consent status</h4>
                    <p className="mt-1 text-xs text-clinic-muted">
                        Consent is separate from contact verification and event
                        authorization. This page only displays the current
                        decision.
                    </p>
                    {consentState.error ? (
                        <div role="alert" className="mt-2 text-sm text-red-700">
                            Consent status could not be loaded.{' '}
                            {consentState.error.message}{' '}
                            <button
                                type="button"
                                className={button}
                                disabled={consentState.isValidating}
                                onClick={() =>
                                    void consentState
                                        .mutate()
                                        .catch(() => undefined)
                                }>
                                Retry consent status
                            </button>
                        </div>
                    ) : !consentState.data ? (
                        <p role="status" className="mt-2 text-sm">
                            Loading consent status…
                        </p>
                    ) : (
                        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                            {consentState.data.map(consent => (
                                <li
                                    key={`${consent.scope}-${consent.channel}`}
                                    className="text-sm">
                                    {consent.scope === 'appointments'
                                        ? 'Appointment notifications'
                                        : 'Follow-up reminders'}{' '}
                                    · {consent.channel.toUpperCase()}:{' '}
                                    <strong>
                                        {consent.status.replaceAll('_', ' ')}
                                    </strong>{' '}
                                    ({consent.reason.replaceAll('_', ' ')})
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}
            {canView && !canViewConsent && (
                <p className="text-sm text-clinic-muted">
                    Consent details are restricted to staff with messaging
                    preference review permission. Delivery eligibility is always
                    checked by the server.
                </p>
            )}
            {!canView ? null : error ? (
                <div role="alert">
                    {normalizeAxiosError(error).message}
                    <button className={button} onClick={() => void mutate()}>
                        Retry contacts
                    </button>
                </div>
            ) : !data ? (
                <p role="status">Loading contacts…</p>
            ) : !Array.isArray(data.data?.contacts) ? (
                <p role="alert">Contacts could not be read.</p>
            ) : (
                <>
                    {(['email', 'sms'] as const).map(value => (
                        <p key={value} className="text-sm">
                            {value.toUpperCase()}:{' '}
                            {contacts.some(
                                contact =>
                                    contact.channel === value &&
                                    contact.role === 'patient' &&
                                    contact.verified_at &&
                                    !contact.revoked_at &&
                                    contact.authorized_events?.some(event =>
                                        patientEngagementEvents.includes(
                                            event as typeof patientEngagementEvents[number],
                                        ),
                                    ),
                            )
                                ? 'Verified contact available; event authorization and clinic configuration still apply'
                                : 'No verified active contact'}
                        </p>
                    ))}
                    <ul className="space-y-3">
                        {contacts.map(contact => (
                            <li
                                key={contact.id}
                                className="rounded-lg border border-clinic-line p-3">
                                <p className="break-all font-semibold">
                                    {contact.address}
                                </p>
                                <p className="text-sm">
                                    {contact.channel.toUpperCase()} ·{' '}
                                    {contact.role === 'billing_copy'
                                        ? 'Billing copy (not eligible for patient engagement)'
                                        : 'Patient'}{' '}
                                    ·{' '}
                                    {contact.revoked_at
                                        ? 'Revoked'
                                        : contact.verified_at
                                        ? 'Verified'
                                        : 'Unverified'}
                                </p>
                                <p className="text-sm">
                                    Authorized events:{' '}
                                    {contact.authorized_events
                                        .map(event => eventLabel(event))
                                        .join(', ') || 'None'}
                                </p>
                                {canEdit && !contact.revoked_at && (
                                    <div className="mt-2 flex gap-2">
                                        {!contact.verified_at && (
                                            <button
                                                className={button}
                                                disabled={busy}
                                                onClick={() => {
                                                    setVerification(contact.id)
                                                    setAttested(false)
                                                }}>
                                                Verify contact
                                            </button>
                                        )}
                                        <button
                                            className={button}
                                            disabled={busy}
                                            onClick={() =>
                                                void act(
                                                    'delete',
                                                    `${base}/${contact.id}`,
                                                )
                                            }>
                                            Revoke contact
                                        </button>
                                    </div>
                                )}
                                {canEdit && verification === contact.id && (
                                    <div className="mt-3 space-y-3">
                                        <label className="block">
                                            Verification method
                                            <select
                                                className={input}
                                                value={method}
                                                onChange={event =>
                                                    setMethod(
                                                        event.target.value,
                                                    )
                                                }>
                                                <option value="in_person">
                                                    In person
                                                </option>
                                                <option value="verified_callback">
                                                    Verified callback
                                                </option>
                                            </select>
                                        </label>
                                        <label className="block text-sm">
                                            <input
                                                type="checkbox"
                                                checked={attested}
                                                onChange={event =>
                                                    setAttested(
                                                        event.target.checked,
                                                    )
                                                }
                                            />{' '}
                                            I verified control of this contact.
                                            Verification does not record patient
                                            consent; event authorization and
                                            current consent are checked
                                            separately.
                                        </label>
                                        <button
                                            className={button}
                                            disabled={busy || !attested}
                                            onClick={() =>
                                                void act(
                                                    'post',
                                                    `${base}/${contact.id}/verify`,
                                                    {
                                                        verification_method: method,
                                                    },
                                                )
                                            }>
                                            Record staff attestation
                                        </button>
                                        <button
                                            className={button}
                                            onClick={() =>
                                                setVerification(null)
                                            }>
                                            Cancel
                                        </button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                    {canEdit && (
                        <form
                            onSubmit={create}
                            className="space-y-3 border-t border-clinic-line pt-4">
                            <h4 className="font-bold">
                                Add unverified contact
                            </h4>
                            <label className="block">
                                Channel
                                <select
                                    className={input}
                                    value={channel}
                                    onChange={event => {
                                        setChannel(
                                            event.target
                                                .value as typeof channel,
                                        )
                                        setAddress('')
                                    }}>
                                    <option value="email">Email</option>
                                    <option value="sms">SMS</option>
                                </select>
                            </label>
                            <label className="block">
                                {channel === 'email'
                                    ? 'Email address'
                                    : 'Phone number (E.164, e.g. +15555550100)'}
                                <input
                                    className={input}
                                    type={channel === 'email' ? 'email' : 'tel'}
                                    required
                                    value={address}
                                    pattern={
                                        channel === 'sms'
                                            ? '\\+[1-9][0-9]{1,14}'
                                            : undefined
                                    }
                                    onChange={event =>
                                        setAddress(event.target.value)
                                    }
                                />
                            </label>
                            <label className="block">
                                Recipient role
                                <select
                                    className={input}
                                    value={role}
                                    onChange={event => {
                                        const next = event.target
                                            .value as typeof role
                                        setRole(next)
                                        if (next === 'billing_copy')
                                            setEvents(current =>
                                                current.filter(
                                                    item =>
                                                        !patientEngagementEvents.includes(
                                                            item as typeof patientEngagementEvents[number],
                                                        ),
                                                ),
                                            )
                                    }}>
                                    <option value="patient">Patient</option>
                                    <option value="billing_copy">
                                        Authorized payer / guardian
                                    </option>
                                </select>
                            </label>
                            <fieldset>
                                <legend>Authorized events</legend>
                                {communicationEvents.map(value => (
                                    <label
                                        key={value}
                                        className="block text-sm">
                                        <input
                                            type="checkbox"
                                            checked={events.includes(value)}
                                            disabled={
                                                role === 'billing_copy' &&
                                                patientEngagementEvents.includes(
                                                    value as typeof patientEngagementEvents[number],
                                                )
                                            }
                                            onChange={event =>
                                                setEvents(
                                                    event.target.checked
                                                        ? [...events, value]
                                                        : events.filter(
                                                              item =>
                                                                  item !==
                                                                  value,
                                                          ),
                                                )
                                            }
                                        />{' '}
                                        {eventLabel(value)}
                                    </label>
                                ))}
                            </fieldset>
                            <button
                                className={button}
                                disabled={busy || !events.length}>
                                Add contact
                            </button>
                        </form>
                    )}
                </>
            )}
        </section>
    )
}
