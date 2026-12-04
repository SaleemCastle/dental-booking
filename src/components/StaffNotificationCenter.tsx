import React, { useEffect, useRef, useState } from 'react'
import { FiBell } from 'react-icons/fi'
import { normalizeAxiosError } from '../lib/api'
import { Appointment, getAppointment } from '../services/appointments'
import {
    getNotificationAppointmentId,
    getStaffNotificationCount,
    getStaffNotifications,
    markAllStaffNotificationsRead,
    markStaffNotificationRead,
    NotificationFilter,
    StaffNotification,
} from '../services/staff-notifications'
import AppointmentDialog, { appointmentButtonClass } from './AppointmentDialog'
import AppointmentSummary from './AppointmentSummary'

type Feed = Awaited<ReturnType<typeof getStaffNotifications>>
const filters: NotificationFilter[] = ['all', 'unread']

const StaffNotificationCenter = ({
    clinicId,
    canMarkRead,
    canOpenAppointment,
}: {
    clinicId: number
    canMarkRead: boolean
    canOpenAppointment: boolean
}) => {
    const [open, setOpen] = useState(false)
    const [filter, setFilter] = useState<NotificationFilter>('all')
    const [page, setPage] = useState(1)
    const [refresh, setRefresh] = useState(0)
    const [count, setCount] = useState<number>()
    const [countError, setCountError] = useState(false)
    const [feed, setFeed] = useState<Feed>()
    const [feedError, setFeedError] = useState(false)
    const [denied, setDenied] = useState(false)
    const [writeDenied, setWriteDenied] = useState(false)
    const [writing, setWriting] = useState(false)
    const [actionMessage, setActionMessage] = useState('')
    const [target, setTarget] = useState<StaffNotification>()
    const [appointment, setAppointment] = useState<Appointment>()
    const [destinationError, setDestinationError] = useState<
        'unavailable' | 'retry'
    >()
    const [destinationRetry, setDestinationRetry] = useState(0)
    const writeRequest = useRef<AbortController>()
    const sectionHeading = useRef<HTMLHeadingElement>(null)
    const destinationHeading = useRef<HTMLHeadingElement>(null)
    const destinationOpener = useRef<HTMLButtonElement>()

    useEffect(() => () => writeRequest.current?.abort(), [])

    useEffect(() => {
        if (denied) return
        const refreshOnFocus = () => setRefresh(value => value + 1)
        window.addEventListener('focus', refreshOnFocus)
        return () => window.removeEventListener('focus', refreshOnFocus)
    }, [denied])

    useEffect(() => {
        if (denied || writing) return
        const request = new AbortController()
        setCountError(false)
        getStaffNotificationCount(clinicId, request.signal).then(
            value => {
                if (!request.signal.aborted) setCount(value)
            },
            cause => {
                if (request.signal.aborted) return
                setCount(undefined)
                if (normalizeAxiosError(cause).statusCode === 403) {
                    setDenied(true)
                } else setCountError(true)
            },
        )
        return () => request.abort()
    }, [clinicId, denied, open, refresh, writing])

    useEffect(() => {
        if (!open || denied || writing) return
        const request = new AbortController()
        setFeed(undefined)
        setFeedError(false)
        getStaffNotifications(clinicId, filter, page, request.signal).then(
            result => {
                if (request.signal.aborted) return
                if (page > result.pagination.lastPage) {
                    setPage(result.pagination.lastPage)
                } else setFeed(result)
            },
            cause => {
                if (request.signal.aborted) return
                if (normalizeAxiosError(cause).statusCode === 403) {
                    setDenied(true)
                } else setFeedError(true)
            },
        )
        return () => request.abort()
    }, [clinicId, denied, filter, open, page, refresh, writing])

    useEffect(() => {
        if (!target || !open || denied) return
        const id = getNotificationAppointmentId(target)
        if (!id || !canOpenAppointment) {
            setDestinationError('unavailable')
            return
        }
        const request = new AbortController()
        getAppointment(id, { clinicId, signal: request.signal }).then(
            result => {
                if (!request.signal.aborted && result.id === id) {
                    setAppointment(result)
                } else if (!request.signal.aborted) {
                    setDestinationError('unavailable')
                }
            },
            cause => {
                if (request.signal.aborted) return
                const { statusCode } = normalizeAxiosError(cause)
                setDestinationError(
                    statusCode === 403 || statusCode === 404
                        ? 'unavailable'
                        : 'retry',
                )
            },
        )
        return () => request.abort()
    }, [canOpenAppointment, clinicId, denied, destinationRetry, open, target])

    useEffect(() => {
        if (target) {
            destinationHeading.current?.focus()
        } else if (destinationOpener.current) {
            const opener = destinationOpener.current
            destinationOpener.current = undefined
            if (opener.isConnected) opener.focus()
            else sectionHeading.current?.focus()
        }
    }, [target])

    const markRead = async (id?: number) => {
        if (denied || !canMarkRead || writeDenied || writeRequest.current)
            return
        const request = new AbortController()
        writeRequest.current = request
        sectionHeading.current?.focus()
        setWriting(true)
        setActionMessage('')
        try {
            if (id === undefined) {
                const { data } = await markAllStaffNotificationsRead(
                    clinicId,
                    request.signal,
                )
                if (!request.signal.aborted) setCount(data.unread_count)
            } else {
                await markStaffNotificationRead(clinicId, id, request.signal)
            }
        } catch (cause) {
            if (request.signal.aborted) return
            const { statusCode } = normalizeAxiosError(cause)
            if (statusCode === 403) {
                setWriteDenied(true)
                setActionMessage(
                    'Changing notification read status is unavailable for your account.',
                )
            } else {
                setActionMessage(
                    statusCode === 404
                        ? 'This notification is unavailable.'
                        : 'Read status could not be updated. Try again.',
                )
            }
        } finally {
            if (!request.signal.aborted) {
                writeRequest.current = undefined
                setFeed(undefined)
                setWriting(false)
            }
        }
    }

    const changePage = (next: number) => {
        setFeed(undefined)
        setPage(next)
    }

    const showReadActions = canMarkRead && !writeDenied && !denied
    const unread = denied ? undefined : count
    const pagination = feed?.pagination
    const retry = () => {
        sectionHeading.current?.focus()
        setRefresh(value => value + 1)
    }

    return (
        <>
            <button
                type="button"
                aria-label={
                    unread === undefined
                        ? 'Notifications'
                        : `Notifications, ${unread} unread`
                }
                aria-haspopup="dialog"
                aria-expanded={open}
                className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-clinic-ink hover:bg-clinic-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-clinic-blue"
                onClick={() => setOpen(true)}>
                <FiBell aria-hidden="true" size={19} />
                {unread > 0 && (
                    <span
                        aria-hidden="true"
                        className="absolute -right-1 -top-1 min-w-[1.25rem] rounded-full bg-clinic-blue px-1 text-center text-xs font-bold leading-5 text-white">
                        {unread > 99 ? '99+' : unread}
                    </span>
                )}
            </button>
            {open && (
                <AppointmentDialog
                    title="Notifications"
                    closeLabel="Close notifications"
                    onClose={() => {
                        destinationOpener.current = undefined
                        setTarget(undefined)
                        setAppointment(undefined)
                        setDestinationError(undefined)
                        setFeed(undefined)
                        setOpen(false)
                    }}>
                    <div className="space-y-4 px-6 py-5 text-sm text-clinic-ink">
                        {denied ? (
                            <p role="alert">
                                Notifications are unavailable for your account.
                            </p>
                        ) : (
                            <>
                                {target && (
                                    <section className="space-y-4">
                                        <button
                                            type="button"
                                            className={appointmentButtonClass}
                                            onClick={() => {
                                                setTarget(undefined)
                                                setAppointment(undefined)
                                                setDestinationError(undefined)
                                            }}>
                                            Back to notifications
                                        </button>
                                        <h2
                                            ref={destinationHeading}
                                            tabIndex={-1}
                                            className="font-bold">
                                            Appointment details
                                        </h2>
                                        {destinationError === 'unavailable' ? (
                                            <p role="alert">
                                                This appointment is unavailable.
                                            </p>
                                        ) : destinationError === 'retry' ? (
                                            <div>
                                                <p role="alert">
                                                    Could not load the
                                                    appointment.
                                                </p>
                                                <button
                                                    type="button"
                                                    className={`${appointmentButtonClass} mt-2`}
                                                    onClick={() => {
                                                        destinationHeading.current?.focus()
                                                        setDestinationError(
                                                            undefined,
                                                        )
                                                        setDestinationRetry(
                                                            value => value + 1,
                                                        )
                                                    }}>
                                                    Retry appointment
                                                </button>
                                            </div>
                                        ) : appointment ? (
                                            <AppointmentSummary
                                                appointment={appointment}
                                            />
                                        ) : (
                                            <p role="status">
                                                Loading appointment…
                                            </p>
                                        )}
                                    </section>
                                )}
                                <section
                                    hidden={Boolean(target)}
                                    className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <h2
                                            ref={sectionHeading}
                                            tabIndex={-1}
                                            className="font-bold">
                                            Notification feed
                                        </h2>
                                        <p aria-live="polite">
                                            {unread !== undefined &&
                                                `${unread} unread`}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div
                                            role="group"
                                            aria-label="Filter notifications"
                                            className="flex gap-2">
                                            {filters.map(option => (
                                                <button
                                                    key={option}
                                                    type="button"
                                                    aria-pressed={
                                                        filter === option
                                                    }
                                                    className={`${appointmentButtonClass} capitalize aria-pressed:border-clinic-blue aria-pressed:text-clinic-blue`}
                                                    onClick={() => {
                                                        if (filter === option)
                                                            return
                                                        setFeed(undefined)
                                                        setFilter(option)
                                                        setPage(1)
                                                    }}>
                                                    {option === 'all'
                                                        ? 'All'
                                                        : 'Unread'}
                                                </button>
                                            ))}
                                        </div>
                                        {showReadActions && (
                                            <button
                                                type="button"
                                                className={`${appointmentButtonClass} ml-auto`}
                                                disabled={
                                                    writing ||
                                                    unread === undefined ||
                                                    unread === 0
                                                }
                                                onClick={() => void markRead()}>
                                                Mark all read
                                            </button>
                                        )}
                                    </div>
                                    {actionMessage && (
                                        <p role="alert">{actionMessage}</p>
                                    )}
                                    {countError && (
                                        <p role="alert">
                                            Could not load the unread count.
                                        </p>
                                    )}
                                    {feedError && (
                                        <p role="alert">
                                            Could not load notifications.
                                        </p>
                                    )}
                                    {(countError || feedError) && (
                                        <button
                                            type="button"
                                            className={appointmentButtonClass}
                                            onClick={retry}>
                                            Retry notifications
                                        </button>
                                    )}
                                    {writing && (
                                        <p role="status">
                                            Updating read status…
                                        </p>
                                    )}
                                    {!feed && !feedError && !writing && (
                                        <p role="status">
                                            Loading notifications…
                                        </p>
                                    )}
                                    {feed && !feed.records.length && (
                                        <p role="status">
                                            {filter === 'unread'
                                                ? 'No unread notifications.'
                                                : 'No notifications yet.'}
                                        </p>
                                    )}
                                    {Boolean(feed?.records.length) && (
                                        <ul className="divide-y divide-clinic-line rounded-md border border-clinic-line">
                                            {feed.records.map(item => (
                                                <li
                                                    key={item.id}
                                                    className="flex flex-wrap justify-between gap-3 p-3">
                                                    <div>
                                                        <p className="font-bold">
                                                            {getNotificationAppointmentId(
                                                                item,
                                                            )
                                                                ? 'Appointment activity'
                                                                : 'Notification'}
                                                        </p>
                                                        <p className="text-clinic-muted">
                                                            <time
                                                                dateTime={
                                                                    item.created_at
                                                                }>
                                                                {new Date(
                                                                    item.created_at,
                                                                ).toLocaleString()}
                                                            </time>
                                                            {' · '}
                                                            {item.read_at ===
                                                            null
                                                                ? 'Unread'
                                                                : 'Read'}
                                                        </p>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <button
                                                            type="button"
                                                            className={
                                                                appointmentButtonClass
                                                            }
                                                            disabled={writing}
                                                            onClick={event => {
                                                                destinationOpener.current =
                                                                    event.currentTarget
                                                                setTarget(item)
                                                            }}>
                                                            Open
                                                        </button>
                                                        {showReadActions &&
                                                            item.read_at ===
                                                                null && (
                                                                <button
                                                                    type="button"
                                                                    className={
                                                                        appointmentButtonClass
                                                                    }
                                                                    disabled={
                                                                        writing
                                                                    }
                                                                    onClick={() =>
                                                                        void markRead(
                                                                            item.id,
                                                                        )
                                                                    }>
                                                                    Mark read
                                                                </button>
                                                            )}
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    {pagination?.lastPage > 1 && (
                                        <nav
                                            aria-label="Notification pages"
                                            className="flex flex-wrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                className={
                                                    appointmentButtonClass
                                                }
                                                disabled={
                                                    writing ||
                                                    pagination.currentPage <= 1
                                                }
                                                onClick={() => {
                                                    sectionHeading.current?.focus()
                                                    changePage(page - 1)
                                                }}>
                                                Previous
                                            </button>
                                            <span>
                                                Page {pagination.currentPage} of{' '}
                                                {pagination.lastPage}
                                            </span>
                                            <button
                                                type="button"
                                                className={
                                                    appointmentButtonClass
                                                }
                                                disabled={
                                                    writing ||
                                                    pagination.currentPage >=
                                                        pagination.lastPage
                                                }
                                                onClick={() => {
                                                    sectionHeading.current?.focus()
                                                    changePage(page + 1)
                                                }}>
                                                Next
                                            </button>
                                        </nav>
                                    )}
                                </section>
                            </>
                        )}
                    </div>
                </AppointmentDialog>
            )}
        </>
    )
}

export default StaffNotificationCenter
