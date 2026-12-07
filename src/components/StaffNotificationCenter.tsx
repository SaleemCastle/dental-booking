import React, { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { FiBell } from 'react-icons/fi'
import { normalizeAxiosError } from '../lib/api'
import { Appointment, getAppointment } from '../services/appointments'
import { ConversationThread, getConversation } from '../services/messaging'
import { getTask, Task } from '../services/tasks'
import {
    getStaffNotificationTarget,
    getStaffNotificationCount,
    getStaffNotifications,
    getOperationalWorkspaceRoute,
    markAllStaffNotificationsRead,
    markStaffNotificationRead,
    NotificationFilter,
    operationalNotificationLabels,
    recheckOperationalNotificationTarget,
    StaffNotification,
} from '../services/staff-notifications'
import AppointmentDialog, { appointmentButtonClass } from './AppointmentDialog'
import AppointmentSummary from './AppointmentSummary'
import StaffNotificationPreferences from './StaffNotificationPreferences'

type Feed = Awaited<ReturnType<typeof getStaffNotifications>>
const filters: NotificationFilter[] = ['all', 'unread']

const StaffNotificationCenter = ({
    clinicId,
    canMarkRead,
    canOpenAppointment,
    canOpenMessage,
    canOpenTask,
    canOpenInventory,
    canOpenSupplier,
    canOpenPurchaseOrder,
    canOpenSupplierReceipt,
    canOpenSupplierInvoice,
    canOpenPriorAuthorization,
    canOpenInsuranceClaim,
}: {
    clinicId: number
    canMarkRead: boolean
    canOpenAppointment: boolean
    canOpenMessage: boolean
    canOpenTask: boolean
    canOpenInventory: boolean
    canOpenSupplier: boolean
    canOpenPurchaseOrder: boolean
    canOpenSupplierReceipt: boolean
    canOpenSupplierInvoice: boolean
    canOpenPriorAuthorization: boolean
    canOpenInsuranceClaim: boolean
}) => {
    const router = useRouter()
    const [open, setOpen] = useState(false)
    const [panel, setPanel] = useState<'feed' | 'preferences'>('feed')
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
    const [conversation, setConversation] = useState<ConversationThread>()
    const [task, setTask] = useState<Task>()
    const [operationalReady, setOperationalReady] = useState(false)
    const [destinationError, setDestinationError] = useState<
        'unavailable' | 'retry'
    >()
    const [destinationRetry, setDestinationRetry] = useState(0)
    const writeRequest = useRef<AbortController>()
    const sectionHeading = useRef<HTMLHeadingElement>(null)
    const destinationHeading = useRef<HTMLHeadingElement>(null)
    const destinationOpener = useRef<HTMLButtonElement>()
    const notificationOpener = useRef<HTMLButtonElement>(null)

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
        const destination = getStaffNotificationTarget(target)
        const id = destination?.id
        const canOpen =
            destination?.kind === 'appointment'
                ? canOpenAppointment
                : destination?.kind === 'conversation_thread'
                ? canOpenMessage
                : destination?.kind === 'task'
                ? canOpenTask
                : destination?.kind === 'inventory_item' ||
                  destination?.kind === 'inventory_lot'
                ? canOpenInventory
                : destination?.kind === 'supplier'
                ? canOpenSupplier
                : destination?.kind === 'purchase_order'
                ? canOpenPurchaseOrder
                : destination?.kind === 'supplier_receipt'
                ? canOpenSupplierReceipt
                : destination?.kind === 'supplier_invoice'
                ? canOpenSupplierInvoice
                : destination?.kind === 'prior_authorization'
                ? canOpenPriorAuthorization
                : destination?.kind === 'insurance_claim'
                ? canOpenInsuranceClaim
                : false
        if (!destination || !id || !canOpen) {
            setDestinationError('unavailable')
            return
        }
        const request = new AbortController()
        if ('type' in destination) {
            setOperationalReady(false)
            recheckOperationalNotificationTarget(
                clinicId,
                destination,
                request.signal,
            ).then(
                allowed => {
                    if (request.signal.aborted) return
                    if (allowed) setOperationalReady(true)
                    else setDestinationError('unavailable')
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
        }
        const load =
            destination.kind === 'appointment'
                ? getAppointment(id, { clinicId, signal: request.signal })
                : destination.kind === 'conversation_thread'
                ? getConversation(id, { clinicId, signal: request.signal })
                : getTask(id, { clinicId, signal: request.signal })
        load.then(
            result => {
                if (request.signal.aborted) return
                if (destination.kind === 'appointment' && result.id === id)
                    setAppointment(result as Appointment)
                else if (
                    destination.kind === 'conversation_thread' &&
                    result.id === id &&
                    (result as ConversationThread).patient_id == null
                )
                    setConversation(result as ConversationThread)
                else if (destination.kind === 'task' && result.id === id)
                    setTask(result as Task)
                else setDestinationError('unavailable')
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
    }, [
        canOpenAppointment,
        canOpenMessage,
        canOpenTask,
        canOpenInventory,
        canOpenSupplier,
        canOpenPurchaseOrder,
        canOpenSupplierReceipt,
        canOpenSupplierInvoice,
        canOpenPriorAuthorization,
        canOpenInsuranceClaim,
        clinicId,
        denied,
        destinationRetry,
        open,
        target,
    ])

    const navigateToTarget = async () => {
        const destination = target && getStaffNotificationTarget(target)
        if (!destination) return
        if ('type' in destination) {
            const route = getOperationalWorkspaceRoute(destination)
            if (!route || !operationalReady) return
            await router.push(route, undefined, { shallow: true })
            setTarget(undefined)
            setAppointment(undefined)
            setConversation(undefined)
            setTask(undefined)
            setDestinationError(undefined)
            setOperationalReady(false)
            setFeed(undefined)
            setOpen(false)
            return
        }
        const query =
            destination.kind === 'conversation_thread'
                ? { tab: 'messages', thread: String(destination.id) }
                : destination.kind === 'task'
                ? { tab: 'dashboard', task: String(destination.id) }
                : { tab: 'calendar' }
        await router.push({ pathname: '/', query }, undefined, {
            shallow: true,
        })
        setTarget(undefined)
        setAppointment(undefined)
        setConversation(undefined)
        setTask(undefined)
        setDestinationError(undefined)
        setFeed(undefined)
        setOpen(false)
    }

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
    const openDestination = target ? getStaffNotificationTarget(target) : null

    return (
        <>
            <button
                ref={notificationOpener}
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
                        setConversation(undefined)
                        setTask(undefined)
                        setOperationalReady(false)
                        setDestinationError(undefined)
                        setFeed(undefined)
                        setPanel('feed')
                        setOpen(false)
                        requestAnimationFrame(() =>
                            notificationOpener.current?.focus(),
                        )
                    }}>
                    <div className="space-y-4 px-6 py-5 text-sm text-clinic-ink">
                        {denied ? (
                            <p role="alert">
                                Notifications are unavailable for your account.
                            </p>
                        ) : (
                            <>
                                {!target && (
                                    <div
                                        role="group"
                                        aria-label="Notification views"
                                        className="flex gap-2">
                                        <button
                                            type="button"
                                            aria-pressed={panel === 'feed'}
                                            className={`${appointmentButtonClass} aria-pressed:border-clinic-blue aria-pressed:text-clinic-blue`}
                                            onClick={() => setPanel('feed')}>
                                            Inbox
                                        </button>
                                        <button
                                            type="button"
                                            aria-pressed={
                                                panel === 'preferences'
                                            }
                                            className={`${appointmentButtonClass} aria-pressed:border-clinic-blue aria-pressed:text-clinic-blue`}
                                            onClick={() =>
                                                setPanel('preferences')
                                            }>
                                            Preferences
                                        </button>
                                    </div>
                                )}
                                {target && (
                                    <section className="space-y-4">
                                        <button
                                            type="button"
                                            className={appointmentButtonClass}
                                            onClick={() => {
                                                setTarget(undefined)
                                                setAppointment(undefined)
                                                setOperationalReady(false)
                                                setDestinationError(undefined)
                                            }}>
                                            Back to notifications
                                        </button>
                                        <h2
                                            ref={destinationHeading}
                                            tabIndex={-1}
                                            className="font-bold">
                                            {openDestination &&
                                            'type' in openDestination
                                                ? operationalNotificationLabels[
                                                      openDestination.type
                                                  ] ??
                                                  'Operational notification'
                                                : openDestination?.kind ===
                                                  'appointment'
                                                ? 'Appointment details'
                                                : openDestination?.kind ===
                                                  'conversation_thread'
                                                ? 'Internal conversation'
                                                : 'Task details'}
                                        </h2>
                                        {destinationError === 'unavailable' ? (
                                            <p role="alert">
                                                This notification target is
                                                unavailable.
                                            </p>
                                        ) : destinationError === 'retry' ? (
                                            <div>
                                                <p role="alert">
                                                    Could not load this target.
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
                                                    Retry target
                                                </button>
                                            </div>
                                        ) : openDestination &&
                                          'type' in openDestination ? (
                                            <div className="space-y-3">
                                                {openDestination.kind ===
                                                    'supplier_invoice' && (
                                                    <p className="text-clinic-muted">
                                                        This invoice was
                                                        recorded for reference.
                                                        It was not posted.
                                                    </p>
                                                )}
                                                {(openDestination.kind ===
                                                    'insurance_claim' ||
                                                    openDestination.kind ===
                                                        'prior_authorization') && (
                                                    <p className="text-clinic-muted">
                                                        This status change does
                                                        not confirm a payment.
                                                    </p>
                                                )}
                                                {operationalReady ? (
                                                    <button
                                                        type="button"
                                                        className={
                                                            appointmentButtonClass
                                                        }
                                                        onClick={() =>
                                                            void navigateToTarget()
                                                        }>
                                                        Open authorized
                                                        workspace
                                                    </button>
                                                ) : (
                                                    <p role="status">
                                                        Rechecking source
                                                        access…
                                                    </p>
                                                )}
                                            </div>
                                        ) : appointment ? (
                                            <>
                                                <AppointmentSummary
                                                    appointment={appointment}
                                                />
                                                <button
                                                    type="button"
                                                    className={
                                                        appointmentButtonClass
                                                    }
                                                    onClick={() =>
                                                        void navigateToTarget()
                                                    }>
                                                    Open calendar
                                                </button>
                                            </>
                                        ) : conversation ? (
                                            <>
                                                <p className="text-clinic-muted">
                                                    Internal conversation #
                                                    {conversation.id}
                                                </p>
                                                <button
                                                    type="button"
                                                    className={
                                                        appointmentButtonClass
                                                    }
                                                    onClick={() =>
                                                        void navigateToTarget()
                                                    }>
                                                    Open conversation
                                                </button>
                                            </>
                                        ) : task ? (
                                            <>
                                                <p className="font-semibold">
                                                    {task.description}
                                                </p>
                                                <p className="text-clinic-muted">
                                                    Due {task.due_date}
                                                </p>
                                                <button
                                                    type="button"
                                                    className={
                                                        appointmentButtonClass
                                                    }
                                                    onClick={() =>
                                                        void navigateToTarget()
                                                    }>
                                                    Open tasks
                                                </button>
                                            </>
                                        ) : (
                                            <p role="status">
                                                Loading appointment…
                                            </p>
                                        )}
                                    </section>
                                )}
                                {!target && panel === 'preferences' && (
                                    <StaffNotificationPreferences
                                        clinicId={clinicId}
                                        canUpdate={!denied}
                                    />
                                )}
                                <section
                                    hidden={Boolean(target) || panel !== 'feed'}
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
                                                            {item.type ===
                                                            'appointment.activity'
                                                                ? 'Appointment activity'
                                                                : item.type ===
                                                                  'message.received'
                                                                ? 'New internal message'
                                                                : item.type.startsWith(
                                                                      'task.',
                                                                  )
                                                                ? item.type ===
                                                                  'task.assigned'
                                                                    ? 'Task assigned'
                                                                    : item.type ===
                                                                      'task.reassigned'
                                                                    ? 'Task reassigned'
                                                                    : 'Task due date changed'
                                                                : operationalNotificationLabels[
                                                                      item.type
                                                                  ] ??
                                                                  'Notification'}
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
                                                                setAppointment(
                                                                    undefined,
                                                                )
                                                                setConversation(
                                                                    undefined,
                                                                )
                                                                setTask(
                                                                    undefined,
                                                                )
                                                                setDestinationError(
                                                                    undefined,
                                                                )
                                                                setOperationalReady(
                                                                    false,
                                                                )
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
