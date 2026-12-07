import React, { useEffect, useRef, useState } from 'react'
import { normalizeAxiosError } from '../lib/api'
import {
    getStaffNotificationPreferences,
    staffNotificationEvents,
    staffNotificationPreferenceLabels,
    StaffNotificationPreference,
    updateStaffNotificationPreference,
} from '../services/staff-notifications'
import { appointmentButtonClass } from './AppointmentDialog'

export default function StaffNotificationPreferences({
    clinicId,
    canUpdate,
}: {
    clinicId: number
    canUpdate: boolean
}) {
    const [preferences, setPreferences] = useState<
        StaffNotificationPreference[]
    >()
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState(false)
    const [denied, setDenied] = useState(false)
    const [savingEvent, setSavingEvent] = useState<string>()
    const [saveError, setSaveError] = useState('')
    const [conflict, setConflict] = useState(false)
    const activeRequest = useRef<AbortController>()
    const loadVersion = useRef(0)

    const load = async () => {
        const version = ++loadVersion.current
        activeRequest.current?.abort()
        const request = new AbortController()
        activeRequest.current = request
        setLoading(true)
        setLoadError(false)
        setDenied(false)
        setConflict(false)
        setSaveError('')
        try {
            const value = await getStaffNotificationPreferences(
                clinicId,
                request.signal,
            )
            if (!request.signal.aborted && version === loadVersion.current)
                setPreferences(value)
        } catch (cause) {
            if (request.signal.aborted || version !== loadVersion.current)
                return
            if (normalizeAxiosError(cause).statusCode === 403) setDenied(true)
            else setLoadError(true)
        } finally {
            if (!request.signal.aborted && version === loadVersion.current)
                setLoading(false)
        }
    }

    useEffect(() => {
        void load()
        return () => {
            loadVersion.current += 1
            activeRequest.current?.abort()
        }
        // Each mounted panel is already isolated by clinic and user session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clinicId])

    const update = async (preference: StaffNotificationPreference) => {
        if (!canUpdate || denied || savingEvent) return
        const request = new AbortController()
        activeRequest.current?.abort()
        activeRequest.current = request
        setSavingEvent(preference.event)
        setSaveError('')
        setConflict(false)
        try {
            const saved = await updateStaffNotificationPreference(
                clinicId,
                preference,
                request.signal,
            )
            if (request.signal.aborted) return
            setPreferences(current =>
                current?.map(item =>
                    item.event === saved.event ? saved : item,
                ),
            )
        } catch (cause) {
            if (request.signal.aborted) return
            const status = normalizeAxiosError(cause).statusCode
            if (status === 403) {
                setDenied(true)
                setSaveError(
                    'Your permission to change notification preferences was revoked. Reload to check access.',
                )
            } else if (status === 409) {
                setConflict(true)
                setSaveError(
                    'This preference changed elsewhere. Reload the current settings before trying again.',
                )
            } else {
                setSaveError(
                    'The preference could not be saved. Your previous setting is still shown. Try again.',
                )
            }
        } finally {
            if (!request.signal.aborted) {
                activeRequest.current = undefined
                setSavingEvent(undefined)
            }
        }
    }

    const retry = () => void load()

    return (
        <section
            aria-labelledby="notification-preferences-heading"
            className="space-y-4">
            <div>
                <h2 id="notification-preferences-heading" className="font-bold">
                    Notification preferences
                </h2>
                <p className="mt-1 text-sm text-clinic-muted">
                    Choose which in-app alerts you receive for this clinic.
                    Changes apply to future alerts; existing notification
                    history stays available.
                </p>
            </div>
            <p className="text-sm text-clinic-muted">
                Available channel: In app. Push notifications are not available.
            </p>
            {!canUpdate && (
                <p role="status" className="text-sm text-clinic-muted">
                    You can view these settings but do not have permission to
                    change them.
                </p>
            )}
            {denied && (
                <div role="alert" className="text-sm text-red-700">
                    Notification preferences are unavailable for your account.{' '}
                    <button
                        type="button"
                        className={appointmentButtonClass}
                        disabled={loading || Boolean(savingEvent)}
                        onClick={retry}>
                        Check access
                    </button>
                </div>
            )}
            {loadError && (
                <div role="alert" className="text-sm text-red-700">
                    Preferences could not be loaded.{' '}
                    <button
                        type="button"
                        className={appointmentButtonClass}
                        disabled={loading}
                        onClick={retry}>
                        Retry preferences
                    </button>
                </div>
            )}
            {saveError && (
                <div role="alert" className="text-sm text-red-700">
                    {saveError}{' '}
                    {conflict && (
                        <button
                            type="button"
                            className={appointmentButtonClass}
                            disabled={loading || Boolean(savingEvent)}
                            onClick={retry}>
                            Reload preferences
                        </button>
                    )}
                </div>
            )}
            {loading && (
                <p role="status" className="text-sm text-clinic-muted">
                    Loading preferences…
                </p>
            )}
            {!loading && !loadError && preferences && (
                <ul className="divide-y divide-clinic-line rounded-md border border-clinic-line">
                    {staffNotificationEvents.map(event => {
                        const preference = preferences.find(
                            item => item.event === event,
                        )
                        if (!preference) return null
                        const saving = savingEvent === event
                        return (
                            <li
                                key={event}
                                className="flex items-center justify-between gap-3 p-3">
                                <div>
                                    <p className="font-semibold">
                                        {
                                            staffNotificationPreferenceLabels[
                                                event
                                            ]
                                        }
                                    </p>
                                    <p className="text-sm text-clinic-muted">
                                        In-app alerts ·{' '}
                                        {preference.enabled ? 'On' : 'Off'}
                                    </p>
                                </div>
                                <label className="flex shrink-0 items-center gap-2">
                                    <span className="text-sm">
                                        {preference.enabled
                                            ? 'Enabled'
                                            : 'Disabled'}
                                    </span>
                                    <input
                                        type="checkbox"
                                        aria-label={`${staffNotificationPreferenceLabels[event]} in-app alerts`}
                                        checked={preference.enabled}
                                        disabled={
                                            !canUpdate ||
                                            denied ||
                                            Boolean(savingEvent)
                                        }
                                        aria-busy={saving || undefined}
                                        onChange={input =>
                                            void update({
                                                ...preference,
                                                enabled:
                                                    input.currentTarget.checked,
                                            })
                                        }
                                        className="h-4 w-4 rounded border-clinic-line text-clinic-blue focus:ring-clinic-blue disabled:cursor-not-allowed"
                                    />
                                </label>
                            </li>
                        )
                    })}
                </ul>
            )}
            {savingEvent && (
                <p role="status" className="text-sm text-clinic-muted">
                    Saving preference…
                </p>
            )}
        </section>
    )
}
