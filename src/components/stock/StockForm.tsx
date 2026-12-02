import React, { FormEvent, useId, useRef, useState } from 'react'
import useSWR from 'swr'
import { normalizeAxiosError } from '../../lib/api'
import {
    getInventoryPage,
    InventoryView,
    saveInventoryRecord,
    StockFields,
    StockPayload,
} from '../../services/inventory'

export type Field = {
    name: string
    label: string
    type?: 'text' | 'email' | 'date' | 'number' | 'textarea'
    required?: boolean
    maxLength?: number
    pattern?: string
    nullable?: boolean
    options?: Record<string, string>
    boolean?: boolean
    reference?: InventoryView
}

export const stockButton =
    'rounded-md border border-clinic-line px-3 py-2 text-sm font-semibold disabled:opacity-50'
const inputClass = 'mt-1 block w-full rounded-md border-clinic-line text-sm'

export const stockErrors = (failure: unknown, conflictHint?: string) => {
    const error = normalizeAxiosError(failure)
    const validation = Object.entries(
        error.errors,
    ).flatMap(([field, messages]) =>
        messages.map(message => `${field.replace(/_/g, ' ')} · ${message}`),
    )
    if (validation.length) return validation
    return error.statusCode === 409 && conflictHint
        ? [error.message, conflictHint]
        : [error.message]
}

function StockInput({
    field,
    name,
    value,
    tenantId,
    lookups,
}: {
    field: Field
    name: string
    value?: StockFields[string]
    tenantId: number
    lookups: InventoryView[]
}) {
    const id = useId()
    const reference = field.reference
    const { data } = useSWR(
        reference && lookups.includes(reference)
            ? ['stock-reference', tenantId, reference]
            : null,
        () =>
            reference &&
            getInventoryPage(tenantId, reference, 1, {}, undefined, 100),
        { shouldRetryOnError: false },
    )
    const props = {
        name,
        required: field.required,
        defaultValue: value == null ? '' : String(value),
        className: inputClass,
    }

    return (
        <label className="block text-sm font-medium">
            {field.label}
            {field.options ? (
                <select {...props}>
                    <option value="" disabled={field.required}>
                        Choose {field.label.toLowerCase()}
                    </option>
                    {Object.entries(field.options).map(([key, label]) => (
                        <option key={key} value={key}>
                            {label}
                        </option>
                    ))}
                </select>
            ) : field.type === 'textarea' ? (
                <textarea {...props} rows={2} maxLength={field.maxLength} />
            ) : (
                <input
                    {...props}
                    type={field.type ?? 'text'}
                    min={field.type === 'number' ? 1 : undefined}
                    step={field.type === 'number' ? 1 : undefined}
                    inputMode={field.pattern ? 'decimal' : undefined}
                    maxLength={field.maxLength}
                    pattern={field.pattern}
                    list={data ? id : undefined}
                />
            )}
            {data && (
                <datalist id={id}>
                    {data.records
                        .filter(row => row.active !== false)
                        .map(row => (
                            <option key={row.id} value={row.id}>
                                {[
                                    row.code ??
                                        row.sku ??
                                        row.asset_tag ??
                                        row.reference,
                                    row.name,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </option>
                        ))}
                </datalist>
            )}
        </label>
    )
}

const readFields = (
    data: FormData,
    fields: Field[],
    prefix = '',
): StockFields => {
    const values: StockFields = {}
    fields.forEach(field => {
        const raw = String(data.get(prefix + field.name) ?? '').trim()
        if (raw === '') {
            if (field.required)
                throw new Error(`Enter ${field.label.toLowerCase()}.`)
            if (field.nullable) values[field.name] = null
            return
        }
        if (field.type === 'number') {
            const number = Number(raw)
            if (!Number.isSafeInteger(number) || number < 1) {
                throw new Error(
                    `Enter a positive record ID for ${field.label.toLowerCase()}.`,
                )
            }
            values[field.name] = number
        } else {
            values[field.name] = field.boolean ? raw === 'true' : raw
        }
    })
    return values
}

export interface StockAction {
    title: string
    path: string | ((values: StockPayload) => string)
    method?: 'post' | 'patch' | 'put'
    fields: Field[]
    lineFields?: Field[]
    values?: StockFields
    lines?: StockFields[]
    idempotent?: boolean
    prepare?: (values: StockPayload) => StockPayload
    note?: string
    conflictHint?: string
}

export function StockForm({
    tenantId,
    lookups,
    action,
    onSaved,
}: {
    tenantId: number
    lookups: InventoryView[]
    action: StockAction
    onSaved: () => void
}) {
    const initialRows = action.lines?.length || 1
    const [rows, setRows] = useState(() =>
        Array.from({ length: initialRows }, (_, i) => i),
    )
    const nextRow = useRef(initialRows)
    const pending = useRef(false)
    const keys = useRef(new Map<string, string>())
    const [busy, setBusy] = useState(false)
    const [errors, setErrors] = useState<string[]>([])
    const [saved, setSaved] = useState(false)
    const [opened, setOpened] = useState(false)
    const [formVersion, setFormVersion] = useState(0)

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (pending.current) return
        pending.current = true
        setBusy(true)
        setSaved(false)
        setErrors([])
        try {
            const data = new FormData(event.currentTarget)
            const values: StockPayload = readFields(data, action.fields)
            if (action.lineFields) {
                const lineFields = action.lineFields
                values.lines = rows.map(row =>
                    readFields(data, lineFields, `line-${row}-`),
                )
            }
            const path =
                typeof action.path === 'string'
                    ? action.path
                    : action.path(values)
            const payload = action.prepare ? action.prepare(values) : values
            const signature = JSON.stringify([path, payload])
            let key = keys.current.get(signature)
            if (action.idempotent && !key) {
                key = crypto.randomUUID()
                keys.current.set(signature, key)
            }
            await saveInventoryRecord(
                tenantId,
                path,
                action.method ?? 'post',
                payload,
                key,
            )
            keys.current.delete(signature)
            setRows(Array.from({ length: initialRows }, (_, i) => i))
            setFormVersion(version => version + 1)
            setSaved(true)
            onSaved()
        } catch (failure) {
            setErrors(stockErrors(failure, action.conflictHint))
        } finally {
            pending.current = false
            setBusy(false)
        }
    }

    return (
        <details
            className="rounded-md border border-clinic-line p-3"
            onToggle={event => {
                if (event.currentTarget.open) setOpened(true)
            }}>
            <summary className="cursor-pointer text-sm font-semibold">
                {action.title}
            </summary>
            {opened && (
                <form
                    key={formVersion}
                    onSubmit={submit}
                    className="mt-3 space-y-3">
                    {action.note && (
                        <p className="text-sm text-clinic-muted">
                            {action.note}
                        </p>
                    )}
                    <fieldset
                        disabled={busy}
                        className="grid gap-3 sm:grid-cols-2">
                        {action.fields.map(field => (
                            <StockInput
                                key={field.name}
                                field={field}
                                name={field.name}
                                value={action.values?.[field.name]}
                                tenantId={tenantId}
                                lookups={lookups}
                            />
                        ))}
                    </fieldset>
                    {action.lineFields && (
                        <fieldset disabled={busy} className="space-y-3">
                            <legend className="text-sm font-semibold">
                                Lines
                            </legend>
                            {rows.map((row, index) => (
                                <fieldset
                                    key={row}
                                    className="grid gap-2 rounded border border-clinic-line p-3 sm:grid-cols-2">
                                    <legend className="px-1 text-sm">
                                        Line {index + 1}
                                    </legend>
                                    {action.lineFields?.map(field => (
                                        <StockInput
                                            key={field.name}
                                            field={field}
                                            name={`line-${row}-${field.name}`}
                                            value={
                                                action.lines?.[row]?.[
                                                    field.name
                                                ]
                                            }
                                            tenantId={tenantId}
                                            lookups={lookups}
                                        />
                                    ))}
                                    {rows.length > 1 && (
                                        <button
                                            type="button"
                                            className={stockButton}
                                            onClick={() =>
                                                setRows(current =>
                                                    current.filter(
                                                        id => id !== row,
                                                    ),
                                                )
                                            }>
                                            Remove line {index + 1}
                                        </button>
                                    )}
                                </fieldset>
                            ))}
                            <button
                                type="button"
                                className={stockButton}
                                disabled={rows.length >= 100}
                                onClick={() => {
                                    const id = nextRow.current++
                                    setRows(current => [...current, id])
                                }}>
                                Add line
                            </button>
                        </fieldset>
                    )}
                    {errors.length > 0 && (
                        <ul role="alert" className="text-sm text-rose-800">
                            {errors.map((message, index) => (
                                <li key={index}>{message}</li>
                            ))}
                        </ul>
                    )}
                    {saved && (
                        <p role="status" className="text-sm text-clinic-muted">
                            Saved.
                        </p>
                    )}
                    <button
                        type="submit"
                        disabled={busy}
                        className={stockButton}>
                        {busy ? 'Saving…' : action.title}
                    </button>
                </form>
            )}
        </details>
    )
}
