import React, { useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { BsCheckCircleFill } from 'react-icons/bs'
import { MdOutlineCalendarMonth, MdOutlinePayments } from 'react-icons/md'
import { AiOutlineClockCircle } from 'react-icons/ai'
import { getDashboardToneClass } from '../services/dashboard'
import { useDashboardSummary } from '../hooks/dashboard'
import { useAssignedTasks } from '../hooks/tasks'
import AssignedTasks from './AssignedTasks'
import {
    useAppointmentMutationSync,
    useAppointmentPermissions,
} from '../hooks/appointments'
import {
    Appointment,
    AppointmentPayload,
    createAppointment,
    updateAppointment,
} from '../services/appointments'
import { appointmentStatusLabels, utcToday } from '../lib/appointment-workflow'
import AppointmentDetails from './AppointmentDetails'
import AppointmentForm from './AppointmentForm'
import {
    appointmentButtonClass,
    appointmentPrimaryClass,
} from './AppointmentDialog'

const CollectionRate = ({
    rate,
    currency,
}: {
    rate: number
    currency?: string
}) => (
    <div className="mt-4">
        <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-clinic-muted">
            {currency && (
                <strong className="text-clinic-ink">{currency}</strong>
            )}
            <span>
                {rate}% collected{currency ? '' : ' from issued invoices.'}
            </span>
        </p>
        <div className="mt-2 h-2 overflow-hidden rounded bg-clinic-canvas">
            <div
                className="h-full rounded bg-clinic-blue"
                style={{ width: `${Math.min(Math.max(rate, 0), 100)}%` }}
            />
        </div>
    </div>
)

const OverviewDashboard = ({
    onOpenPatient,
}: {
    onOpenPatient?: (id: number) => void
}) => {
    const router = useRouter()
    const {
        summary,
        error,
        isLoading,
        isValidating,
        retry,
        canView,
    } = useDashboardSummary()
    const tasks = useAssignedTasks(canView)
    const refreshDashboard = () => Promise.allSettled([retry(), tasks.retry()])
    const access = useAppointmentPermissions()
    const syncAppointment = useAppointmentMutationSync()
    const [selectedId, setSelectedId] = useState<number | null>(null)
    const [editor, setEditor] = useState<{
        appointment: Appointment | null
    } | null>(null)
    const [notice, setNotice] = useState('')
    const savingRef = useRef(false)

    const save = async (payload: Partial<AppointmentPayload>) => {
        if (
            savingRef.current ||
            !editor ||
            (editor.appointment ? !access.canUpdate : !access.canCreate)
        ) {
            throw new Error(
                'You do not have permission to save this appointment.',
            )
        }
        savingRef.current = true
        try {
            const saved = editor.appointment
                ? await updateAppointment(editor.appointment.id, payload)
                : await createAppointment(payload as AppointmentPayload)
            await syncAppointment(saved, editor.appointment)
            setEditor(null)
            setSelectedId(saved.id)
            setNotice(
                editor.appointment
                    ? 'Appointment updated.'
                    : 'Appointment booked.',
            )
        } finally {
            savingRef.current = false
        }
    }

    if (!canView) {
        return (
            <p role="alert" className="p-8 text-sm text-clinic-muted">
                You do not have permission to view the dashboard.
            </p>
        )
    }

    return (
        <section className="px-8 py-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-extrabold text-clinic-ink">
                    Clinic overview
                </h1>
                <div className="flex flex-wrap gap-3">
                    <button
                        type="button"
                        disabled={
                            isValidating ||
                            tasks.isValidating ||
                            tasks.pendingId !== null
                        }
                        className={appointmentButtonClass}
                        onClick={() => void refreshDashboard()}>
                        {isValidating || tasks.isValidating
                            ? 'Refreshing...'
                            : 'Refresh dashboard'}
                    </button>
                    {access.canCreate && (
                        <button
                            type="button"
                            className={appointmentPrimaryClass}
                            onClick={() => {
                                setNotice('')
                                setEditor({ appointment: null })
                            }}>
                            Book appointment
                        </button>
                    )}
                </div>
            </div>
            <p className="mb-4 text-sm text-clinic-muted">
                Today&apos;s activity · {utcToday()} · UTC
            </p>
            <span role="status" className="sr-only">
                {isLoading
                    ? 'Loading dashboard...'
                    : isValidating
                    ? 'Refreshing dashboard...'
                    : ''}
            </span>
            {notice && (
                <p
                    role="status"
                    className="mb-4 rounded-md bg-clinic-mint p-3 text-sm text-clinic-ink">
                    {notice}
                </p>
            )}
            {error && (
                <div
                    role="alert"
                    className="rounded-md border border-clinic-rose bg-white p-4 text-sm font-bold text-rose-700 shadow-sm">
                    <p>{error.message}</p>
                    <button
                        type="button"
                        disabled={isValidating}
                        className={`${appointmentButtonClass} mt-3`}
                        onClick={() => void retry()}>
                        Retry dashboard
                    </button>
                </div>
            )}
            {!error && (
                <div aria-busy={isValidating}>
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {isLoading
                            ? Array.from({ length: 4 }).map((_, index) => (
                                  <div
                                      key={index}
                                      className="rounded-md border border-clinic-line bg-white p-4 shadow-sm">
                                      <div className="mb-4 h-6 w-24 rounded bg-clinic-canvas" />
                                      <div className="h-9 w-20 rounded bg-clinic-canvas" />
                                      <div className="mt-2 h-5 w-32 rounded bg-clinic-canvas" />
                                  </div>
                              ))
                            : summary?.metrics.map(metric => (
                                  <div
                                      key={metric.label}
                                      className="rounded-md border border-clinic-line bg-white p-4 shadow-sm">
                                      <div
                                          className={`mb-4 inline-flex rounded px-2 py-1 text-xs font-bold ${getDashboardToneClass(
                                              metric.tone,
                                          )}`}>
                                          {metric.label}
                                      </div>
                                      {metric.currencyValues?.length ? (
                                          <ul
                                              aria-label="Unpaid invoice balances by currency"
                                              className="space-y-2">
                                              {metric.currencyValues.map(
                                                  total => (
                                                      <li
                                                          key={total.currency}
                                                          className="flex flex-wrap items-baseline gap-x-2 font-extrabold text-clinic-ink">
                                                          <span className="text-sm">
                                                              {total.currency}
                                                          </span>
                                                          <span className="break-all text-2xl">
                                                              {total.value}
                                                          </span>
                                                      </li>
                                                  ),
                                              )}
                                          </ul>
                                      ) : (
                                          <div className="text-3xl font-extrabold text-clinic-ink">
                                              {metric.value}
                                          </div>
                                      )}
                                      <p className="mt-1 text-sm text-clinic-muted">
                                          {metric.detail}
                                      </p>
                                  </div>
                              ))}
                    </div>

                    <div className="mt-6 grid grid-cols-[1.7fr_1fr] gap-6">
                        <div className="rounded-md border border-clinic-line bg-white shadow-sm">
                            <div className="flex items-center justify-between border-b border-clinic-line px-5 py-4">
                                <div>
                                    <p className="text-xs font-bold uppercase text-clinic-muted">
                                        Reservations
                                    </p>
                                    <h3 className="text-lg font-extrabold text-clinic-ink">
                                        Today&apos;s appointments
                                    </h3>
                                    <p className="mt-1 text-xs text-clinic-muted">
                                        Times in UTC
                                    </p>
                                </div>
                                <MdOutlineCalendarMonth className="text-2xl text-clinic-blue" />
                            </div>
                            <div className="divide-y divide-clinic-line">
                                {isLoading && (
                                    <div className="px-5 py-8 text-sm font-bold text-clinic-muted">
                                        Loading today&apos;s appointments...
                                    </div>
                                )}

                                {!isLoading &&
                                    summary?.todayAppointments.map(
                                        appointment => (
                                            <div
                                                key={appointment.id}
                                                className="grid grid-cols-[72px_1fr_150px_120px] items-center px-5 py-4">
                                                <p className="text-sm font-bold text-clinic-ink">
                                                    {appointment.time}
                                                </p>
                                                <div>
                                                    <p className="font-bold text-clinic-ink">
                                                        {appointment.patient}
                                                    </p>
                                                    <p className="text-sm text-clinic-muted">
                                                        {appointment.treatment}
                                                    </p>
                                                </div>
                                                <div>
                                                    <span
                                                        className={`w-fit rounded px-2 py-1 text-xs font-bold ${getDashboardToneClass(
                                                            appointment.statusTone,
                                                        )}`}>
                                                        {appointment.status}
                                                    </span>
                                                    {appointment.paymentDue && (
                                                        <p className="mt-2 text-xs font-bold text-rose-700">
                                                            Payment due
                                                        </p>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={!access.canView}
                                                    aria-label={`View appointment ${appointment.id} for ${appointment.patient}`}
                                                    onClick={() =>
                                                        setSelectedId(
                                                            appointment.id,
                                                        )
                                                    }
                                                    className={`${appointmentButtonClass} disabled:opacity-50`}>
                                                    View
                                                </button>
                                            </div>
                                        ),
                                    )}

                                {!isLoading &&
                                    summary?.todayAppointments.length === 0 && (
                                        <div className="px-5 py-8 text-sm font-bold text-clinic-muted">
                                            No appointments scheduled for today.
                                        </div>
                                    )}
                            </div>
                        </div>

                        <div className="space-y-6">
                            <div className="rounded-md border border-clinic-line bg-white p-5 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <p className="text-xs font-bold uppercase text-clinic-muted">
                                            Revenue
                                        </p>
                                        <h3 className="text-lg font-extrabold text-clinic-ink">
                                            Payment health
                                        </h3>
                                    </div>
                                    <MdOutlinePayments className="text-2xl text-clinic-blue" />
                                </div>
                                {isLoading ? (
                                    <p className="mt-4 text-sm text-clinic-muted">
                                        Loading collection rate...
                                    </p>
                                ) : summary?.billingTotals === null ? (
                                    <p className="mt-4 text-sm text-clinic-muted">
                                        Invoice read access is required to view
                                        payment health.
                                    </p>
                                ) : summary?.billingTotals?.length ? (
                                    <div aria-label="Collection rates by currency">
                                        {summary.billingTotals.map(total => (
                                            <CollectionRate
                                                key={total.currency}
                                                currency={total.currency}
                                                rate={total.collectionRate}
                                            />
                                        ))}
                                    </div>
                                ) : summary?.billingTotals?.length === 0 ? (
                                    <p className="mt-4 text-sm text-clinic-muted">
                                        No issued invoices.
                                    </p>
                                ) : summary?.collectionRate != null ? (
                                    <CollectionRate
                                        rate={summary.collectionRate}
                                    />
                                ) : (
                                    <p className="mt-4 text-sm text-clinic-muted">
                                        Collection rate unavailable.
                                    </p>
                                )}
                            </div>

                            <div className="rounded-md border border-clinic-line bg-white p-5 shadow-sm">
                                <div className="flex items-center gap-2">
                                    <AiOutlineClockCircle className="text-xl text-clinic-blue" />
                                    <h3 className="font-extrabold text-clinic-ink">
                                        Staff worklist
                                    </h3>
                                </div>
                                <div className="mt-4 space-y-3">
                                    {isLoading && (
                                        <p className="text-sm font-bold text-clinic-muted">
                                            Loading staff worklist...
                                        </p>
                                    )}

                                    {!isLoading &&
                                        summary?.staffWorklist.map(item => (
                                            <div
                                                key={item}
                                                className="flex gap-3 text-sm text-clinic-muted">
                                                <BsCheckCircleFill className="mt-0.5 shrink-0 text-clinic-teal" />
                                                <span>{item}</span>
                                            </div>
                                        ))}

                                    {!isLoading &&
                                        summary?.staffWorklist.length === 0 && (
                                            <p className="text-sm font-bold text-clinic-muted">
                                                No staff workload items for
                                                today.
                                            </p>
                                        )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <AssignedTasks
                worklist={tasks}
                focusTaskId={
                    typeof router.query.task === 'string' &&
                    /^[1-9]\d*$/.test(router.query.task)
                        ? Number(router.query.task)
                        : undefined
                }
                onOpenPatient={onOpenPatient}
                onOpenAppointment={setSelectedId}
            />
            {selectedId !== null && access.canView && (
                <AppointmentDetails
                    key={selectedId}
                    id={selectedId}
                    onClose={() => setSelectedId(null)}
                    onEdit={appointment => {
                        if (access.canUpdate) {
                            setSelectedId(null)
                            setEditor({ appointment })
                        }
                    }}
                    onUpdated={async (saved, previous) => {
                        await syncAppointment(saved, previous)
                        setNotice(
                            `Appointment ${appointmentStatusLabels[
                                saved.status
                            ].toLowerCase()}.`,
                        )
                    }}
                />
            )}
            {editor &&
                (editor.appointment ? access.canUpdate : access.canCreate) && (
                    <AppointmentForm
                        key={editor.appointment?.id ?? 'new'}
                        appointment={editor.appointment}
                        date={utcToday()}
                        onClose={() => setEditor(null)}
                        onSave={save}
                    />
                )}
        </section>
    )
}

export default OverviewDashboard
