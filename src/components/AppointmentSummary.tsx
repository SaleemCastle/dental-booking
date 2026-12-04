import React from 'react'
import {
    appointmentStatusClasses,
    appointmentStatusLabels,
    formatAppointmentRange,
} from '../lib/appointment-workflow'
import type { Appointment } from '../services/appointments'

const AppointmentSummary = ({ appointment }: { appointment: Appointment }) => {
    const field = (label: string, value: React.ReactNode) => (
        <div>
            <dt className="text-xs font-bold uppercase text-clinic-muted">
                {label}
            </dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-clinic-ink">
                {value || 'Not assigned'}
            </dd>
        </div>
    )

    return (
        <>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-lg font-extrabold text-clinic-ink">
                        {appointment.patientName}
                    </h2>
                    <p className="mt-1 text-sm text-clinic-muted">
                        {appointment.startsAt.slice(0, 10)} ·{' '}
                        {formatAppointmentRange(appointment)} UTC
                    </p>
                </div>
                <span
                    className={`rounded-md px-3 py-1 text-sm font-bold ${
                        appointmentStatusClasses[appointment.status]
                    }`}>
                    {appointmentStatusLabels[appointment.status]}
                </span>
            </div>
            <dl className="grid gap-5 sm:grid-cols-2">
                {field('Provider', appointment.dentistName)}
                {field('Treatment', appointment.treatmentName)}
                {field('Room', appointment.roomName)}
                {field('Chair', appointment.chairName)}
                {field('Duration', `${appointment.duration_minutes} minutes`)}
                {field('Payment', appointment.paymentStatus)}
                {field('Appointment type', appointment.appointment_type)}
                {field('Description / notes', appointment.description)}
                {appointment.checked_in_at &&
                    field(
                        'Checked in (UTC)',
                        new Date(appointment.checked_in_at).toISOString(),
                    )}
                {appointment.completed_at &&
                    field(
                        'Completed (UTC)',
                        new Date(appointment.completed_at).toISOString(),
                    )}
                {appointment.cancelled_at &&
                    field(
                        'Cancelled (UTC)',
                        new Date(appointment.cancelled_at).toISOString(),
                    )}
                {appointment.cancellation_reason &&
                    field(
                        'Cancellation reason',
                        appointment.cancellation_reason,
                    )}
            </dl>
        </>
    )
}

export default AppointmentSummary
