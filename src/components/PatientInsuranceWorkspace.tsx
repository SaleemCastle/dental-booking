import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuthSession } from '../context/AuthSessionContext'
import { getInsurancePermissions } from '../lib/permissions'
import { insuranceApi, InsuranceOptions, InsuranceRecord } from '../services/insurance'
import { getInvoices, Invoice } from '../services/billing'
import {
    formatRecord,
    InsuranceButton,
    InsuranceCard,
    InsuranceField,
    InsuranceForm,
    InsuranceTimeline,
    randomCommandKey,
    useInsuranceRequest,
} from './insurance/InsurancePrimitives'

const text = (record: Record<string, unknown>, key: string) => {
    const value = record[key]
    return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}
const num = (record: Record<string, unknown>, key: string) => {
    const value = Number(record[key])
    return Number.isSafeInteger(value) && value > 0 ? value : null
}
const version = (record: Record<string, unknown>) =>
    Number(record.lock_version ?? record.version ?? 1)
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Insurance records are unavailable.'
const chronological = (rows: InsuranceRecord[]) => [...rows].sort((a, b) =>
    Date.parse(text(a, 'recorded_at') || text(a, 'created_at')) - Date.parse(text(b, 'recorded_at') || text(b, 'created_at')),
)

const historyFields: Array<[string, string]> = [
    ['outcome', 'Reported outcome'], ['channel', 'Channel'], ['source', 'Source'],
    ['service_date', 'Service date'], ['checked_at', 'Check time'], ['reason', 'Reason'],
    ['coverage_priority', 'Recorded priority'], ['active', 'Association active'],
]

function PatientAssociationPanel({
    patientId,
    association,
    estimates,
    options,
    access,
    onChanged,
}: {
    patientId: number
    association: InsuranceRecord
    estimates: InsuranceRecord[]
    options: InsuranceOptions
    access: ReturnType<typeof getInsurancePermissions>
    onChanged: () => Promise<void>
}) {
    const associationId = association.id
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [history, setHistory] = useState<InsuranceRecord[]>([])
    const [policies, setPolicies] = useState<InsuranceRecord[]>([])
    const [checks, setChecks] = useState<InsuranceRecord[]>([])
    const [benefits, setBenefits] = useState<InsuranceRecord[]>([])
    const [revealed, setRevealed] = useState<Record<string, InsuranceRecord>>({})
    const [claimError, setClaimError] = useState('')
    const [claims, setClaims] = useState<InsuranceRecord[]>([])
    const [selectedClaimId, setSelectedClaimId] = useState<number | null>(null)
    const [claimDetails, setClaimDetails] = useState<InsuranceRecord | null>(null)
    const [submissions, setSubmissions] = useState<InsuranceRecord[]>([])
    const [claimEvents, setClaimEvents] = useState<InsuranceRecord[]>([])
    const [responses, setResponses] = useState<InsuranceRecord[]>([])
    const [appeals, setAppeals] = useState<InsuranceRecord[]>([])
    const [authorizations, setAuthorizations] = useState<InsuranceRecord[]>([])
    const [authorizationHistory, setAuthorizationHistory] = useState<Record<number, InsuranceRecord[]>>({})
    const [invoices, setInvoices] = useState<Invoice[]>([])
    const [invoiceId, setInvoiceId] = useState('')
    const [invoiceItemId, setInvoiceItemId] = useState('')

    const reload = useCallback(async () => {
        setLoading(true)
        setError('')
        const tasks: Array<Promise<unknown>> = []
        if (access.patientView) {
            tasks.push(insuranceApi.patient.associationHistory(options, patientId, associationId).then(page => setHistory(page.records)))
            tasks.push(insuranceApi.patient.policies(options, patientId, associationId).then(page => setPolicies(page.records)))
            tasks.push(insuranceApi.patient.checks(options, patientId, associationId).then(page => setChecks(page.records)))
            tasks.push(insuranceApi.patient.benefits(options, patientId, associationId).then(page => setBenefits(page.records)))
        }
        if (access.claimsView)
            tasks.push(insuranceApi.claims.list(options, patientId).then(page => setClaims(page.records.filter(item => Number(item.association_id) === associationId))))
        if (access.priorAuthorizationsView)
            tasks.push(insuranceApi.authorizations.list(options, patientId).then(page => setAuthorizations(page.records.filter(item => Number(item.association_id) === associationId))))
        if (access.obligationsPropose)
            tasks.push(getInvoices({ patient_id: patientId, per_page: 100 }, { tenantId: options.tenantId }).then(page => setInvoices(page.records.filter(invoice => invoice.patient_id === patientId))))
        const results = await Promise.allSettled(tasks)
        const failed = results.find(result => result.status === 'rejected')
        if (failed?.status === 'rejected') setError(errorText(failed.reason))
        setLoading(false)
    }, [access, associationId, options, patientId])

    useEffect(() => { void reload() }, [reload])

    const refresh = async () => {
        await reload()
        await onChanged()
    }

    const policyFields: InsuranceField[] = [
        { name: 'policy_number', label: 'Policy number (sensitive)', maxLength: 255, clearable: true },
        { name: 'membership_id', label: 'Member ID (sensitive)', maxLength: 255, clearable: true },
        { name: 'subscriber_name', label: 'Subscriber name (sensitive)', maxLength: 255, clearable: true },
        { name: 'relationship', label: 'Patient relationship to subscriber', kind: 'select', clearable: true, options: ['self', 'spouse', 'child', 'other'].map(value => ({ value, label: value })) },
        { name: 'plan_id', label: 'Tenant plan ID (optional)', kind: 'number', min: 1, clearable: true },
        { name: 'effective_date', label: 'Effective date', kind: 'date', clearable: true },
        { name: 'expiry_date', label: 'Expiry date', kind: 'date', clearable: true },
        { name: 'reason', label: 'Reason for this policy revision', required: true, maxLength: 2000 },
    ]
    const checkFields: InsuranceField[] = [
        { name: 'outcome', label: 'Outcome reported by staff', kind: 'select', required: true, options: ['unknown', 'active', 'inactive', 'unable_to_verify'].map(value => ({ value, label: value })) },
        { name: 'channel', label: 'Manual source channel', kind: 'select', required: true, options: ['external_card', 'external_portal', 'telephone', 'paper', 'other'].map(value => ({ value, label: value })) },
        { name: 'checked_at', label: 'When staff checked', kind: 'datetime-local', required: true },
        { name: 'service_date', label: 'Optional service date', kind: 'date' },
        { name: 'policy_revision_id', label: 'Policy revision (optional)', kind: 'select', options: policies.map(row=>({value:String(row.id),label:`Policy revision #${row.id} · v${row.version}`})) },
        { name: 'reference', label: 'External reference (sensitive)', maxLength: 255 },
        { name: 'provenance', label: 'What staff observed and where', kind: 'textarea', required: true, maxLength: 2000 },
    ]
    const benefitFields: InsuranceField[] = [
        { name: 'source', label: 'Reported source', kind: 'select', required: true, options: [{ value: 'patient_reported', label: 'Patient reported' }, { value: 'staff_observation', label: 'Staff observation' }] },
        { name: 'scope', label: 'Scope', kind: 'select', required: true, options: ['all', 'category', 'procedure'].map(value => ({ value, label: value })) },
        { name: 'category', label: 'Category (for category scope)', maxLength: 255 },
        { name: 'procedure_code', label: 'Procedure code (only if known)', maxLength: 100 },
        { name: 'code_system', label: 'Code system (optional)', maxLength: 100 },
        { name: 'coverage', label: 'Reported coverage', kind: 'select', required: true, options: ['covered', 'excluded', 'unknown', 'unspecified'].map(value => ({ value, label: value })) },
        { name: 'benefit_type', label: 'Reported benefit type', kind: 'select', required: true, options: ['percentage', 'fixed', 'unknown', 'unspecified'].map(value => ({ value, label: value })) },
        { name: 'percentage', label: 'Reported percentage', pattern: '^\\d{1,3}(\\.\\d{1,2})?$' },
        { name: 'amount', label: 'Reported fixed amount', pattern: '^\\d{1,12}(\\.\\d{1,2})?$' },
        { name: 'currency', label: 'Currency for reported amounts', maxLength: 3, pattern: '[A-Z]{3}' },
        { name: 'annual_limit', label: 'Reported annual limit', pattern: '^\\d{1,12}(\\.\\d{1,2})?$' },
        { name: 'visit_limit', label: 'Reported visit limit', pattern: '^\\d{1,12}(\\.\\d{1,2})?$' },
        { name: 'procedure_limit', label: 'Reported procedure limit', pattern: '^\\d{1,12}(\\.\\d{1,2})?$' },
        { name: 'waiting_period_days', label: 'Reported waiting period (days)', kind: 'number', min: 0 },
        { name: 'prior_authorization_required', label: 'Was prior authorization reported as required?', kind: 'boolean' },
        { name: 'service_from', label: 'Reported service date from', kind: 'date' },
        { name: 'service_to', label: 'Reported service date through', kind: 'date' },
        { name: 'observed_at', label: 'Observation time', kind: 'datetime-local', required: true },
        { name: 'reference', label: 'External reference (sensitive)', maxLength: 255 },
        { name: 'provenance', label: 'Source and what was reported', kind: 'textarea', required: true, maxLength: 2000 },
        { name: 'reason', label: 'Record or correction reason', kind: 'textarea', required: true, maxLength: 2000 },
        { name: 'supersedes_id', label: 'Benefit observation to correct (optional)', kind: 'select', options: benefits.map(row=>({value:String(row.id),label:`Observation #${row.id} · ${text(row,'coverage')}`})) },
    ]
    const insurerId = num(association, 'insurer_id')
    const selectedInvoice = invoices.find(invoice => String(invoice.id) === invoiceId && invoice.patient_id === patientId)
    const eligibleInvoices = invoices.filter(invoice => invoice.patient_id === patientId && ['issued', 'partially_paid'].includes(invoice.status))
    const selectedInvoiceItem = selectedInvoice?.items.find(item => String(item.id) === invoiceItemId)
    const createObligation = async (input: Record<string, string | number | boolean | null>) => {
        if (!access.obligationsPropose || !insurerId || !selectedInvoice || !selectedInvoiceItem)
            throw new Error('Select an issued invoice and one of its lines for this patient and insurer.')
        await insuranceApi.obligations.create(options, {
            insurer_id: insurerId,
            association_id: associationId,
            invoice_id: selectedInvoice.id,
            invoice_item_id: selectedInvoiceItem.id,
            proposed_amount: String(input.proposed_amount),
            currency: selectedInvoice.currency,
            source_provenance: String(input.source_provenance),
        }, randomCommandKey())
        setInvoiceId(''); setInvoiceItemId('')
        await refresh()
    }

    const createPolicy = async (input: Record<string, string | number | boolean | null>) => {
        const latest = policies.reduce((max, item) => Math.max(max, Number(item.version ?? 0)), 0)
        const { reason, ...fields } = input
        const nonempty = Object.entries(fields).filter(([, value]) => value !== null && value !== '')
        if (!nonempty.length) throw new Error('Enter at least one policy field or select a field to clear.')
        await insuranceApi.patient.createPolicyRevision(options, patientId, associationId, {
            ...Object.fromEntries(nonempty), expected_version: latest, reason,
        })
        await refresh()
    }

    const recordCheck = async (input: Record<string, string | number | boolean | null>) => {
        await insuranceApi.patient.createCheck(options, patientId, associationId, input)
        await refresh()
    }
    const recordBenefit = async (input: Record<string, string | number | boolean | null>) => {
        await insuranceApi.patient.createBenefit(options, patientId, associationId, input)
        await refresh()
    }

    const reveal = async (kind: 'policy' | 'check' | 'benefit', id: number) => {
        const key = `${kind}-${id}`
        try {
            const record = kind === 'policy'
                ? await insuranceApi.patient.revealPolicy(options, patientId, associationId, id)
                : kind === 'check'
                ? await insuranceApi.patient.revealCheck(options, patientId, associationId, id)
                : await insuranceApi.patient.benefitDetails(options, patientId, associationId, id)
            setRevealed(previous => ({ ...previous, [key]: record }))
        } catch (failure) {
            setError(errorText(failure))
        }
    }

    return (
        <div className="space-y-5">
            <InsuranceCard title="Patient-insurer relationship" description="Provider association status and priority are administrative records. Neither establishes eligibility or primary coverage by list order.">
                <p className="text-sm font-semibold text-clinic-ink">{text(association, 'insurer_name') || text(association, 'unverified_insurer_name') || `Insurer #${association.insurer_id ?? 'unverified'}`}</p>
                <p className="text-xs text-clinic-muted">Association #{associationId} · priority {association.coverage_priority == null ? 'not assigned' : String(association.coverage_priority)} · {association.active === false ? 'inactive association' : 'association record active'}</p>
                {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
                {loading ? <p role="status" className="text-sm text-clinic-muted">Loading insurance history…</p> : (
                    <div className="space-y-5">
                        <div>
                            <h4 className="mb-2 text-sm font-bold">Association history</h4>
                            <InsuranceTimeline records={history} empty="No association revisions are recorded." renderRecord={record => formatRecord(record, historyFields)} />
                        </div>
                        <div className="grid gap-5 xl:grid-cols-2">
                            <div className="space-y-3">
                                <h4 className="text-sm font-bold">Policy history</h4>
                                <InsuranceTimeline records={policies} empty="No policy details recorded. A provider-only association is valid." renderRecord={record => (
                                    <>
                                        {formatRecord(record, [['policy_number_masked', 'Policy number (masked)'], ['membership_id_masked', 'Member ID (masked)'], ['has_subscriber_name', 'Subscriber name recorded'], ['relationship', 'Patient relationship'], ['plan_id', 'Plan ID'], ['effective_date', 'Effective date'], ['expiry_date', 'Expiry date'], ['version', 'Policy revision']])}
                                        {access.patientReveal && num(record, 'id') && <InsuranceButton onClick={() => void reveal('policy', num(record, 'id')!)}>Audited reveal identifiers</InsuranceButton>}
                                        {revealed[`policy-${record.id}`] && <p role="status" className="mt-2 whitespace-pre-wrap rounded bg-clinic-canvas p-3 text-xs">{JSON.stringify(revealed[`policy-${record.id}`])}</p>}
                                    </>
                                )} />
                                {access.patientManage && <InsuranceForm fields={policyFields} submitLabel="Record policy revision" onSubmit={createPolicy} note="Policy fields are encrypted by the API. Blank fields are retained; use a clear checkbox to explicitly clear one. The patient relationship records self, spouse, child or other; it grants no access to another patient." />}
                            </div>
                            <div className="space-y-3">
                                <h4 className="text-sm font-bold">Manual eligibility observations</h4>
                                <p className="text-xs text-clinic-muted">These are staff-recorded external reports, not live checks or guarantees. An active report is not confirmed benefits or payment.</p>
                                <InsuranceTimeline records={checks} empty="No manual eligibility observations recorded." renderRecord={record => (
                                    <>
                                        {formatRecord(record, [['outcome', 'Reported outcome'], ['channel', 'Manual channel'], ['source', 'Record type'], ['service_date', 'Service date'], ['checked_at', 'Checked at'], ['has_reference', 'External reference recorded']])}
                                        {access.patientReveal && num(record, 'id') && <InsuranceButton onClick={() => void reveal('check', num(record, 'id')!)}>Audited reveal provenance</InsuranceButton>}
                                        {revealed[`check-${record.id}`] && <p role="status" className="mt-2 whitespace-pre-wrap rounded bg-clinic-canvas p-3 text-xs">{JSON.stringify(revealed[`check-${record.id}`])}</p>}
                                    </>
                                )} />
                                {access.patientManage && <InsuranceForm fields={checkFields} submitLabel="Record manual observation" onSubmit={recordCheck} note="No insurer or card-reader integration is called. Check date and service date are separate; a missing service date means unspecified scope." />}
                            </div>
                        </div>
                        <div>
                            <h4 className="mb-2 text-sm font-bold">Benefit observations</h4>
                            <p className="mb-3 text-xs text-clinic-muted">Source and coverage are recorded observations only. No current coverage resolver, benefit use, or limit consumption is implied.</p>
                            <InsuranceTimeline records={benefits} empty="No benefit rules or patient-reported benefit observations recorded." renderRecord={record => (
                                <>
                                    {formatRecord(record, [['source', 'Reported source'], ['scope', 'Scope'], ['coverage', 'Reported coverage'], ['benefit_type', 'Reported benefit type'], ['percentage', 'Reported percentage'], ['amount', 'Reported amount'], ['currency', 'Currency'], ['annual_limit', 'Reported annual cap'], ['visit_limit', 'Reported visit cap'], ['procedure_limit', 'Reported procedure cap'], ['prior_authorization_required', 'Prior authorization reported'], ['service_from', 'Service dates from'], ['service_to', 'Service dates through'], ['confirmation', 'Confirmation']])}
                                    <p className="mt-2 text-xs font-semibold text-amber-800">Unconfirmed benefit observation · not a payer decision or financial limit balance</p>
                                    {access.patientReveal && num(record, 'id') && <InsuranceButton onClick={() => void reveal('benefit', num(record, 'id')!)}>Audited reveal provenance</InsuranceButton>}
                                    {revealed[`benefit-${record.id}`] && <p role="status" className="mt-2 whitespace-pre-wrap rounded bg-clinic-canvas p-3 text-xs">{JSON.stringify(revealed[`benefit-${record.id}`])}</p>}
                                </>
                            )} />
                            {access.patientManage && <InsuranceForm fields={benefitFields} submitLabel="Record unconfirmed benefit observation" onSubmit={recordBenefit} note="Corrections append a new observation linked by supersedes_id. Monetary values remain the reported source values; no calculations, confirmation, currency conversion or benefit-limit consumption occur." />}
                        </div>
                        {access.claimsView && <ClaimWorkflow patientId={patientId} associationId={associationId} policies={policies} estimates={estimates} options={options} access={access} onChanged={refresh} />}
                        {access.priorAuthorizationsView && <PriorAuthorizationWorkflow patientId={patientId} associationId={associationId} policies={policies} claims={claims} options={options} access={access} onChanged={refresh} />}
                        {access.obligationsPropose && <InsuranceCard title="Propose insurer obligation" description="Select an issued invoice and its line for this patient. This is an explicit nonposting proposal; approval does not alter the invoice or create a payment.">
                            {!insurerId && <p role="status" className="text-sm text-clinic-muted">This association has no verified clinic insurer ID, so it cannot be used for an insurer obligation proposal.</p>}
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="text-sm font-semibold">Issued invoice for this patient<select className="mt-1 block w-full rounded-md border border-clinic-line bg-white px-3 py-2" value={invoiceId} onChange={event => { setInvoiceId(event.target.value); setInvoiceItemId('') }}><option value="">Select invoice…</option>{eligibleInvoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.invoice_number} · {invoice.currency} · {invoice.status}</option>)}</select></label>
                                <label className="text-sm font-semibold">Invoice line<select className="mt-1 block w-full rounded-md border border-clinic-line bg-white px-3 py-2" value={invoiceItemId} onChange={event => setInvoiceItemId(event.target.value)} disabled={!selectedInvoice}><option value="">Select line…</option>{selectedInvoice?.items.map(item => <option key={item.id} value={item.id}>{item.description} · {item.total ?? item.line_total ?? item.unit_price}</option>)}</select></label>
                            </div>
                            {selectedInvoice && selectedInvoice.patient_id === patientId && selectedInvoiceItem && <InsuranceForm key={`${selectedInvoice.id}-${selectedInvoiceItem.id}`} fields={[
                                { name: 'proposed_amount', label: `Explicit proposed amount (${selectedInvoice.currency})`, required: true, pattern: '^(?:0|[1-9][0-9]{0,7})(?:\\.[0-9]{1,2})?$' },
                                { name: 'source_provenance', label: 'Proposal basis and provenance', kind: 'textarea', required: true, maxLength: 2000 },
                            ]} submitLabel="Create nonposting proposal" onSubmit={createObligation} note="The backend checks that the invoice is eligible, the selected line belongs to it, the currency matches, and the explicit amount does not exceed the gross line charge." />}
                            {!eligibleInvoices.length && <p role="status" className="text-sm text-clinic-muted">No issued or partially paid invoices are available for this patient.</p>}
                        </InsuranceCard>}
                        {access.remittancesRecord && insurerId && <InsuranceCard title="Record remittance advice line" description="The advice is bound to the current patient and association. It is a staff observation, not cash received or a financial posting.">
                            <InsuranceForm fields={[
                                { name: 'external_reference', label: 'Advice reference', required: true, maxLength: 200 },
                                { name: 'advice_date', label: 'Advice date', kind: 'date', required: true },
                                { name: 'communication_channel', label: 'Manual source channel', kind: 'select', required: true, options: ['portal', 'email', 'fax', 'paper', 'phone', 'other'].map(value => ({ value, label: value })) },
                                { name: 'source_provenance', label: 'How staff received or transcribed the advice', kind: 'textarea', required: true, maxLength: 2000 },
                                { name: 'currency', label: 'Advice currency', required: true, maxLength: 3, pattern: '[A-Z]{3}' },
                                ...(['billed_amount', 'allowed_amount', 'paid_amount', 'denied_amount', 'adjusted_amount'] as const).map(name => ({ name, label: `${name.replace('_amount', '')} amount (reported; optional)`, pattern: '^(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?$' })),
                                { name: 'adjustment_reason', label: 'Reported adjustment reason (optional)', maxLength: 2000 },
                            ]} submitLabel="Record nonposting advice" onSubmit={async input => {
                                const line: Record<string, string | number> = { patient_id: patientId, association_id: associationId }
                                for (const field of ['billed_amount', 'allowed_amount', 'paid_amount', 'denied_amount', 'adjusted_amount', 'adjustment_reason']) {
                                    const value = input[field]
                                    if (typeof value === 'string' && value.trim()) line[field] = value.trim()
                                }
                                await insuranceApi.remittances.create(options, { ...input, insurer_id: insurerId, lines: [line] }, randomCommandKey())
                                await refresh()
                            }} note="The insurer and patient/association IDs are taken from this selected association and patient. Reported paid amounts remain advice observations; they never create cash, allocations, or postings." />
                        </InsuranceCard>}
                        {access.remittancesView && insurerId && <PatientRemittanceHistory patientId={patientId} associationId={associationId} insurerId={insurerId} options={options} canCorrect={access.remittancesCorrect} />}
                    </div>
                )}
            </InsuranceCard>
        </div>
    )
}

function PatientRemittanceHistory({ patientId, associationId, insurerId, options, canCorrect }: {
    patientId: number; associationId: number; insurerId: number; options: InsuranceOptions; canCorrect: boolean
}) {
    const [rows, setRows] = useState<Array<{ advice: InsuranceRecord; line: InsuranceRecord }>>([])
    const [selectedId, setSelectedId] = useState<number | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const reload = useCallback(async () => {
        setLoading(true); setError('')
        try {
            const page = await insuranceApi.remittances.list(options, { insurer_id: insurerId, per_page: 100 })
            const matches = await Promise.all(page.records.map(async advice => {
                const lines = await insuranceApi.remittances.lines(options, advice.id)
                return lines.records
                    .filter(line => Number(line.patient_id) === patientId && Number(line.association_id) === associationId)
                    .map(line => ({ advice, line }))
            }))
            const next = matches.flat()
            setRows(next)
            setSelectedId(current => next.some(row => row.advice.id === current) ? current : null)
        } catch (failure) { setError(errorText(failure)) }
        finally { setLoading(false) }
    }, [associationId, insurerId, options, patientId])
    useEffect(() => { void reload() }, [reload])
    const selected = rows.find(row => row.advice.id === selectedId)
    return <InsuranceCard title="Remittance advice history for this patient and association" description="Only advice lines returned for this exact patient and association are shown. Advice is immutable and never represents cash receipt.">
        {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
        {loading ? <p role="status" className="text-sm">Loading advice history…</p> : rows.length ? <InsuranceTimeline records={rows.map(({ advice, line }) => ({ ...advice, line }))} empty="No matching advice lines." renderRecord={record => {
            const adviceId = Number(record.id)
            const line = record.line as InsuranceRecord
            return <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-3">{formatRecord(record, [['id','Advice ID'], ['external_reference','Advice reference'], ['advice_date','Advice date'], ['communication_channel','Channel'], ['source_provenance','Staff provenance'], ['currency','Currency'], ['corrects_remittance_id','Corrects advice']])}{formatRecord(line, [['billed_amount','Reported billed'], ['allowed_amount','Reported allowed'], ['paid_amount','Reported paid'], ['denied_amount','Reported denied'], ['adjusted_amount','Reported adjusted'], ['adjustment_reason','Adjustment reason']])}<InsuranceButton onClick={() => setSelectedId(adviceId)}>Select for correction</InsuranceButton></div></div>
        }} /> : <p role="status" className="text-sm text-clinic-muted">No remittance advice lines for this patient and association.</p>}
        {canCorrect && selected && <InsuranceForm key={selected.advice.id} fields={[
            { name: 'correction_reason', label: 'Reason for correcting advice', kind: 'textarea', required: true, maxLength: 2000 },
            { name: 'external_reference', label: 'Replacement advice reference', required: true, maxLength: 200 },
            { name: 'advice_date', label: 'Replacement advice date', kind: 'date', required: true },
            { name: 'communication_channel', label: 'Manual source channel', kind: 'select', required: true, options: ['portal','email','fax','paper','phone','other'].map(value => ({ value, label: value })) },
            { name: 'source_provenance', label: 'How staff received or transcribed replacement advice', kind: 'textarea', required: true, maxLength: 2000 },
            ...(['billed_amount','allowed_amount','paid_amount','denied_amount','adjusted_amount'] as const).map(name => ({ name, label: `${name.replace('_amount','')} amount (reported; optional)`, pattern: '^(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?$' })),
            { name: 'adjustment_reason', label: 'Reported adjustment reason (optional)', maxLength: 2000 },
        ]} submitLabel="Record linked correction" onSubmit={async input => {
            const line: Record<string, string | number> = { patient_id: patientId, association_id: associationId }
            for (const field of ['billed_amount','allowed_amount','paid_amount','denied_amount','adjusted_amount','adjustment_reason']) {
                const value = input[field]
                if (typeof value === 'string' && value.trim()) line[field] = value.trim()
            }
            await insuranceApi.remittances.correct(options, selected.advice.id, {
                correction_reason: input.correction_reason,
                external_reference: input.external_reference,
                advice_date: input.advice_date,
                communication_channel: input.communication_channel,
                source_provenance: input.source_provenance,
                currency: selected.advice.currency,
                lines: [line],
            }, randomCommandKey())
            setSelectedId(null); await reload()
        }} note={`Creates an immutable correction linked to advice #${selected.advice.id}, retaining insurer and ${String(selected.advice.currency ?? 'original')} currency. It does not post any amount.`} />}
    </InsuranceCard>
}

function ClaimWorkflow({
    patientId, associationId, policies, estimates, options, access, onChanged,
}: {
    patientId: number; associationId: number; policies: InsuranceRecord[]; estimates: InsuranceRecord[]; options: InsuranceOptions
    access: ReturnType<typeof getInsurancePermissions>; onChanged: () => Promise<void>
}) {
    const [claims, setClaims] = useState<InsuranceRecord[]>([])
    const [selected, setSelected] = useState<InsuranceRecord | null>(null)
    const [submissions, setSubmissions] = useState<InsuranceRecord[]>([])
    const [responses, setResponses] = useState<InsuranceRecord[]>([])
    const [events, setEvents] = useState<InsuranceRecord[]>([])
    const [appeals, setAppeals] = useState<InsuranceRecord[]>([])
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(true)
    const { start: startSelection } = useInsuranceRequest()
    const requestedClaim = useRef<number | null>(null)
    const reload = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
            const result = await insuranceApi.claims.list(options, patientId)
            setClaims(result.records.filter(record => Number(record.association_id) === associationId))
        } catch (failure) { setError(errorText(failure)) } finally { setLoading(false) }
    }, [associationId, options, patientId])
    useEffect(() => { void reload() }, [reload])
    const refresh = async () => { await reload(); await onChanged() }
    const selectClaim = async (claim: Record<string, unknown>) => {
        const id = num(claim, 'id')
        if (!id) return
        requestedClaim.current = id
        const signal = startSelection()
        const selectedOptions = { ...options, signal }
        setSelected(null)
        setSubmissions([])
        setResponses([])
        setEvents([])
        setAppeals([])
        setError('')
        const jobs: Array<Promise<unknown>> = []
        if (access.claimsView) jobs.push(
            insuranceApi.claims.show(selectedOptions, patientId, id).then(row => { if (!signal.aborted) setSelected(row) }),
            insuranceApi.claims.submissions(selectedOptions, patientId, id).then(page => { if (!signal.aborted) setSubmissions(page.records) }),
            insuranceApi.claims.events(selectedOptions, patientId, id).then(page => { if (!signal.aborted) setEvents(page.records) }),
        )
        if (access.claimResponsesView) jobs.push(insuranceApi.claims.responses(selectedOptions, patientId, id).then(page => { if (!signal.aborted) setResponses(page.records) }))
        if (access.claimAppealsView) jobs.push(insuranceApi.claims.appeals(selectedOptions, patientId, id).then(page => { if (!signal.aborted) setAppeals(page.records) }))
        const failed = (await Promise.allSettled(jobs)).find(result => result.status === 'rejected')
        if (!signal.aborted && failed?.status === 'rejected') setError(errorText(failed.reason))
    }
    const action = async (run: () => Promise<unknown>) => { setError(''); try { await run(); await refresh(); if (selected && requestedClaim.current === selected.id) await selectClaim(selected) } catch (failure) { setError(errorText(failure)) } }
    const selectedId = selected ? num(selected, 'id') : null
    const lockVersion = selected ? version(selected) : 1
    return (
        <InsuranceCard title="Claims, responses and appeals" description="Claim readiness and submissions record clinic workflow only. They do not transmit to an insurer or imply acknowledgement, approval, or payment.">
            {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
            {loading ? <p role="status" className="text-sm text-clinic-muted">Loading claims…</p> : <InsuranceTimeline records={claims} empty="No claims recorded for this association." renderRecord={claim => <div className="flex flex-wrap items-center justify-between gap-3"><div>{formatRecord(claim, [['id', 'Local claim ID'], ['status', 'Clinic workflow state'], ['lock_version', 'Version'], ['corrects_claim_id', 'Corrects claim'], ['created_at', 'Created']])}</div><InsuranceButton onClick={() => void selectClaim(claim)}>Open claim history</InsuranceButton></div>} />}
            {access.claimsPrepare && <InsuranceForm fields={[
                { name: 'policy_revision_id', label: 'Policy revision (optional)', kind: 'select', options: policies.map(row=>({value:String(row.id),label:`Policy revision #${row.id} · v${row.version}`})) },
                { name: 'estimate_id', label: 'Estimate snapshot for this association (optional)', kind: 'select', options: estimates.filter(row=>Number(row.association_id)===associationId).map(row=>({value:String(row.id),label:`Estimate #${row.id} · ${text(row,'service_date')}`})) },
            ]} submitLabel="Create claim draft" onSubmit={input => action(() => insuranceApi.claims.create(options, patientId, { ...input, association_id: associationId }))} note="The API binds this draft to the current patient and clinic. Claim IDs are local; no insurer is contacted." />}
            {selected && selectedId && <div className="space-y-4 rounded-md border border-clinic-line bg-clinic-canvas p-4">
                <h4 className="text-sm font-bold">Claim #{selectedId} · {text(selected, 'status') || 'status unavailable'}</h4>
                {formatRecord(selected, [['association_id', 'Association'], ['policy_revision_id', 'Policy revision'], ['estimate_id', 'Estimate snapshot'], ['corrects_claim_id', 'Corrected claim predecessor'], ['lock_version', 'Current version'], ['created_at', 'Created']])}
                {text(selected, 'status') === 'draft' && access.claimsPrepare && <InsuranceForm fields={[
                    { name: 'treatment_description', label: 'Treatment description', required: true, maxLength: 1000 },
                    { name: 'service_date', label: 'Service date', kind: 'date', required: true },
                    { name: 'quantity', label: 'Quantity', kind: 'number', min: 1, required: true },
                    { name: 'unit_amount', label: 'Unit amount', required: true, pattern: '^(0|[1-9][0-9]{0,7})(\\.[0-9]{1,2})?$' },
                    { name: 'currency', label: 'Currency', required: true, maxLength: 3, pattern: '[A-Z]{3}' },
                    { name: 'procedure_code', label: 'Procedure code (only if known)' },
                    { name: 'code_system', label: 'Code system (optional)' },
                    { name: 'expected_version', label: 'Expected claim version', kind: 'number', min: 1, required: true },
                ]} submitLabel="Add claim line" onSubmit={input => action(() => insuranceApi.claims.addLine(options, patientId, selectedId, { ...input, expected_version: lockVersion }))} note="Each line is a commercial snapshot. Use a real procedure code only when known; no invoice or balance changes." />}
                {text(selected, 'status') === 'draft' && <InsuranceButton onClick={() => void action(() => insuranceApi.claims.readiness(options, patientId, selectedId, lockVersion))}>Validate local claim readiness</InsuranceButton>}
                {['draft', 'ready'].includes(text(selected, 'status')) && access.claimsPrepare && <InsuranceForm fields={[{ name: 'reason', label: 'Cancellation reason', required: true, maxLength: 500 }]} submitLabel="Cancel claim" onSubmit={input => action(() => insuranceApi.claims.cancel(options, patientId, selectedId, lockVersion, String(input.reason)))} />}
                {['draft', 'ready'].includes(text(selected, 'status')) && access.claimsSubmit && <InsuranceForm fields={[{ name: 'channel', label: 'Staff submission channel', kind: 'select', required: true, options: ['portal', 'email', 'paper', 'other'].map(value => ({ value, label: value })) }, { name: 'method_note', label: 'Staff note (optional)', maxLength: 500 }]} submitLabel="Record staff submission" onSubmit={input => action(() => insuranceApi.claims.submit(options, patientId, selectedId, { expected_version: lockVersion, channel: input.channel, ...(input.method_note ? { channel_metadata: { method_note: input.method_note } } : {}) }, randomCommandKey()))} note="Records that staff submitted a snapshot. This does not send it or confirm insurer receipt." />}
                {['submitted'].includes(text(selected, 'status')) && access.claimCorrectionsPrepare && <InsuranceForm fields={[{ name: 'correction_reason', label: 'Reason for corrected claim', required: true, maxLength: 2000 }]} submitLabel="Create corrected claim draft" onSubmit={input => action(() => insuranceApi.claims.correct(options, patientId, selectedId, String(input.correction_reason)))} note="Creates a new claim linked to this predecessor; the original stays immutable." />}
                {access.claimResponsesRecord && <InsuranceForm fields={[
                    { name: 'submission_id', label: 'Submission for this claim', kind: 'select', required: true, options: submissions.map(row=>({value:String(row.id),label:`Submission #${row.id} · ${text(row,'channel')}`})) },
                    { name: 'response_type', label: 'Staff-recorded response', kind: 'select', required: true, options: ['acknowledged', 'under_review', 'additional_information_requested', 'rejected', 'approved', 'partially_approved', 'denied'].map(value => ({ value, label: value })) },
                    { name: 'insurer_response_at', label: 'Reported response time', kind: 'datetime-local', required: true },
                    { name: 'communication_channel', label: 'Manual channel', kind: 'select', required: true, options: ['phone', 'portal', 'email', 'fax', 'paper', 'other'].map(value => ({ value, label: value })) },
                    { name: 'requested_information', label: 'Additional information requested (required for that response type)', maxLength: 4000 },
                    { name: 'response_deadline', label: 'Reported response deadline', kind: 'date' },
                    { name: 'approved_amount', label: 'Reported approved amount (optional; not posted)' },
                    { name: 'currency', label: 'Currency when amount is supplied', maxLength: 3, pattern: '[A-Z]{3}' },
                    { name: 'insurer_reference', label: 'Reported insurer reference (sensitive)', maxLength: 255 },
                    { name: 'source_provenance', label: 'How staff received this response', kind: 'textarea', required: true, maxLength: 2000 },
                    { name: 'notes', label: 'Staff notes', kind: 'textarea', maxLength: 2000 },
                ]} submitLabel="Record manual response" onSubmit={input => {
                    if (input.response_type === 'additional_information_requested' && !input.requested_information) throw new Error('Enter the requested information before recording this response.')
                    return action(() => insuranceApi.claims.recordResponse(options, patientId, selectedId, input))
                }} note="Responses are staff-entered observations. An approved amount does not post a payment or confirm cash received." />}
                {access.claimAppealsManage && <InsuranceForm fields={[
                    { name: 'submission_id', label: 'This claim submission', kind: 'select', required: true, options: submissions.map(row=>({value:String(row.id),label:`Submission #${row.id} · ${text(row,'channel')} · ${text(row,'status')}`})) },
                    { name: 'decision_response_id', label: 'Recorded denial response for this claim', kind: 'select', required: true, options: responses.filter(row=>['denied','rejected'].includes(text(row,'response_type'))).map(row=>({value:String(row.id),label:`Response #${row.id} · ${text(row,'response_type')} · ${text(row,'insurer_response_at')}`})) },
                    { name: 'appeal_reason', label: 'Appeal reason', kind: 'textarea', required: true, maxLength: 8000 },
                ]} submitLabel="Create appeal draft" onSubmit={input => action(() => insuranceApi.claims.createAppeal(options, patientId, selectedId, input))} note="Only a recorded coverage denial qualifies by default; administrative rejections are not assumed appealable." />}
                <div className="grid gap-4 lg:grid-cols-2">
                    <div><h5 className="mb-2 text-sm font-bold">Immutable submission history</h5><InsuranceTimeline records={submissions} empty="No staff submission recorded." renderRecord={record => formatRecord(record, [['channel', 'Staff channel'], ['status', 'Local status'], ['submitted_at', 'Recorded at'], ['actor_id', 'Staff actor']])} /></div>
                    <div><h5 className="mb-2 text-sm font-bold">Manual insurer response history</h5><InsuranceTimeline records={responses} empty="No staff-recorded insurer responses." renderRecord={record => formatRecord(record, [['response_type', 'Reported response'], ['insurer_response_at', 'Reported at'], ['communication_channel', 'Manual channel'], ['requested_information', 'Requested information'], ['response_deadline', 'Reported deadline'], ['approved_amount', 'Reported approved amount'], ['currency', 'Currency'], ['actor_id', 'Staff actor']])} /></div>
                    <div><h5 className="mb-2 text-sm font-bold">Appeal history</h5><InsuranceTimeline records={appeals} empty="No appeals recorded." renderRecord={record => {
                        const appealId=Number(record.id)
                        const appealSubmissions=Array.isArray(record.submissions)?record.submissions as InsuranceRecord[]:[]
                        const appealResponses=Array.isArray(record.responses)?record.responses as InsuranceRecord[]:[]
                        return <div className="space-y-3">{formatRecord(record, [['id', 'Appeal ID'], ['status', 'Clinic workflow state'], ['submission_id', 'Related claim submission'], ['decision_response_id', 'Related denial observation'], ['appeal_reason', 'Appeal reason'], ['created_at', 'Created']])}
                            {text(record,'status')==='draft' && access.claimAppealsManage && <InsuranceForm fields={[{name:'channel',label:'Manual appeal submission channel',kind:'select',required:true,options:['portal','email','fax','paper','other'].map(value=>({value,label:value}))}]} submitLabel="Record appeal submission" onSubmit={input=>action(()=>insuranceApi.claims.submitAppeal(options,patientId,selectedId,appealId,input))} note="Records the clinic's submission channel; it does not transmit the appeal or prove insurer receipt." />}
                            {appealSubmissions.length>0 && <InsuranceTimeline records={appealSubmissions} empty="No appeal submissions." renderRecord={item=>formatRecord(item,[['id','Appeal submission ID'],['channel','Channel'],['submitted_at','Recorded at'],['actor_id','Staff actor']])}/>}
                            {access.claimAppealsManage && appealSubmissions.length>0 && ['submitted','under_review'].includes(text(record,'status')) && <InsuranceForm fields={[{name:'appeal_submission_id',label:'Appeal submission to respond to',kind:'select',required:true,options:appealSubmissions.map(item=>({value:String(item.id),label:`Appeal submission #${item.id}`}))},{name:'response_type',label:'Staff-recorded appeal response',kind:'select',required:true,options:['acknowledged','under_review','approved','partially_approved','denied'].map(value=>({value,label:value}))},{name:'insurer_response_at',label:'Reported response time',kind:'datetime-local',required:true},{name:'communication_channel',label:'Manual response channel',kind:'select',required:true,options:['phone','portal','email','fax','paper','other'].map(value=>({value,label:value}))},{name:'source_provenance',label:'How staff received this response',kind:'textarea',required:true,maxLength:2000},{name:'insurer_reference',label:'Reported insurer reference',maxLength:255},{name:'approved_amount',label:'Reported approved amount (optional)',pattern:'^(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?$'},{name:'currency',label:'Currency (if amount supplied)',maxLength:3,pattern:'[A-Z]{3}'},{name:'notes',label:'Staff notes',kind:'textarea',maxLength:2000}]} submitLabel="Record manual appeal response" onSubmit={input=>action(()=>insuranceApi.claims.recordAppealResponse(options,patientId,selectedId,appealId,input))} note="A reported approval is an observation only, not payment, benefit confirmation or insurer API confirmation." />}
                            {appealResponses.length>0 && <InsuranceTimeline records={appealResponses} empty="No appeal responses." renderRecord={item=>formatRecord(item,[['response_type','Reported response'],['insurer_response_at','Reported at'],['communication_channel','Channel'],['source_provenance','Provenance'],['approved_amount','Reported amount'],['currency','Currency'],['actor_id','Staff actor']])}/>}
                            {access.claimAppealsManage && ['draft','submitted'].includes(text(record,'status')) && <InsuranceButton onClick={()=>void action(()=>insuranceApi.claims.withdrawAppeal(options,patientId,selectedId,appealId))}>Withdraw appeal</InsuranceButton>}
                        </div>
                    }} /></div>
                    <div><h5 className="mb-2 text-sm font-bold">Claim lifecycle events</h5><InsuranceTimeline records={events} empty="No lifecycle events recorded." renderRecord={record => formatRecord(record, [['event_type', 'Event'], ['status', 'Clinic workflow state'], ['reason', 'Reason'], ['actor_id', 'Staff actor']])} /></div>
                </div>
            </div>}
        </InsuranceCard>
    )
}

function PriorAuthorizationWorkflow({
    patientId, associationId, policies, claims, options, access, onChanged,
}: {
    patientId: number; associationId: number; policies: InsuranceRecord[]; claims: InsuranceRecord[]; options: InsuranceOptions
    access: ReturnType<typeof getInsurancePermissions>; onChanged: () => Promise<void>
}) {
    const [rows, setRows] = useState<InsuranceRecord[]>([])
    const [selected, setSelected] = useState<InsuranceRecord | null>(null)
    const [history, setHistory] = useState<InsuranceRecord[]>([])
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(true)
    const { start: startSelection } = useInsuranceRequest()
    const requestedAuthorization = useRef<number | null>(null)
    const reload = useCallback(async () => {
        setLoading(true); setError('')
        try { const page = await insuranceApi.authorizations.list(options, patientId); setRows(page.records.filter(row => Number(row.association_id) === associationId)) }
        catch (failure) { setError(errorText(failure)) } finally { setLoading(false) }
    }, [associationId, options, patientId])
    useEffect(() => { void reload() }, [reload])
    const openHistory = async (id: number) => {
        requestedAuthorization.current = id
        const signal = startSelection()
        const selectedOptions = { ...options, signal }
        setSelected(null)
        setHistory([])
        setError('')
        try {
            const [row, page] = await Promise.all([
                insuranceApi.authorizations.show(selectedOptions, patientId, id),
                insuranceApi.authorizations.history(selectedOptions, patientId, id),
            ])
            if (!signal.aborted) { setSelected(row); setHistory(page.records) }
        } catch (failure) { if (!signal.aborted) setError(errorText(failure)) }
    }
    const action = async (run: () => Promise<unknown>) => {
        setError('')
        try {
            await run()
            await reload()
            await onChanged()
            if (selected && requestedAuthorization.current === selected.id) await openHistory(selected.id)
        } catch (failure) { setError(errorText(failure)) }
    }
    const selectedId = selected ? num(selected, 'id') : null
    const currentVersion = selected ? version(selected) : 1
    const creationFields: InsuranceField[] = [
        { name: 'request_date', label: 'Request date', kind: 'date', required: true },
        { name: 'treatment_description', label: 'Treatment description', required: true, maxLength: 4000 },
        { name: 'requested_amount', label: 'Requested amount', required: true, pattern: '^(0|[1-9][0-9]{0,11})(\\.[0-9]{1,2})?$' },
        { name: 'currency', label: 'Currency', required: true, maxLength: 3, pattern: '[A-Z]{3}' },
        { name: 'policy_revision_id', label: 'Policy revision (optional)', kind: 'select', options: policies.map(row=>({value:String(row.id),label:`Policy revision #${row.id} · v${row.version}`})) },
        { name: 'claim_id', label: 'Claim for this patient and association (optional)', kind: 'select', options: claims.map(row=>({value:String(row.id),label:`Claim #${row.id} · ${text(row,'status')}`})) },
    ]
    return (
        <InsuranceCard title="Prior authorizations" description="Staff records request and reported decisions manually. A recorded request does not prove insurer receipt; an approval observation is not a payment.">
            {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
            {loading ? <p role="status" className="text-sm text-clinic-muted">Loading prior authorizations…</p> : <InsuranceTimeline records={rows} empty="No prior authorization records." renderRecord={row => <div className="flex flex-wrap items-center justify-between gap-3">{formatRecord(row, [['id', 'Request ID'], ['request_identifier', 'Clinic request identifier'], ['status', 'Local workflow status'], ['request_date', 'Request date'], ['requested_amount', 'Requested amount'], ['currency', 'Currency']])}<InsuranceButton onClick={() => { const id = num(row, 'id'); if (id) void openHistory(id) }}>Open history</InsuranceButton></div>} />}
            {access.priorAuthorizationsManage && <InsuranceForm fields={creationFields} submitLabel="Create prior authorization draft" onSubmit={input => action(() => insuranceApi.authorizations.create(options, patientId, { ...input, association_id: associationId }, randomCommandKey()))} note="This creates a local draft. The API stores no insurer reference until staff later records one, and does not send a request." />}
            {selected && selectedId && <div className="space-y-4 rounded-md border border-clinic-line bg-clinic-canvas p-4">
                <h4 className="text-sm font-bold">Authorization #{selectedId} · {text(selected, 'status')}</h4>
                {access.priorAuthorizationsManage && ['draft', 'requested', 'pending'].includes(text(selected, 'status')) && <InsuranceForm fields={[
                    { name: 'communication_channel', label: 'Manual request channel', kind: 'select', required: true, options: ['phone', 'portal', 'email', 'fax', 'paper', 'other'].map(value => ({ value, label: value })) },
                    { name: 'source_provenance', label: 'How staff sent the request', kind: 'textarea', required: true, maxLength: 2000 },
                ]} submitLabel="Record staff sent request" onSubmit={input => action(() => insuranceApi.authorizations.recordRequest(options, patientId, selectedId, { expected_version: currentVersion, ...input }))} note="This records a staff action; it is not proof the insurer received the request." />}
                {access.priorAuthorizationsDecide && <InsuranceForm fields={[
                    { name: 'decision_type', label: 'Reported decision', kind: 'select', required: true, options: ['acknowledged', 'approved', 'partially_approved', 'denied', 'additional_information_requested'].map(value => ({ value, label: value })) },
                    { name: 'decision_at', label: 'Reported decision time', kind: 'datetime-local', required: true },
                    { name: 'communication_channel', label: 'Manual channel', kind: 'select', required: true, options: ['phone', 'portal', 'email', 'fax', 'paper', 'other'].map(value => ({ value, label: value })) },
                    { name: 'authorized_amount', label: 'Reported authorized amount (optional)' },
                    { name: 'currency', label: 'Currency when amount is supplied', maxLength: 3, pattern: '[A-Z]{3}' },
                    { name: 'authorized_scope', label: 'Reported authorized scope', maxLength: 4000 },
                    { name: 'valid_from', label: 'Reported validity from', kind: 'date' },
                    { name: 'valid_through', label: 'Reported validity through', kind: 'date' },
                    { name: 'insurer_reference', label: 'Reported insurer reference (sensitive)', maxLength: 200 },
                    ...(history.some(row=>row.decision_id) ? [{ name: 'corrects_decision_id', label: 'Decision observation to correct (optional)', kind: 'select' as const, options: history.filter(row=>row.decision_id).map(row=>({value:String(row.decision_id),label:`Decision #${row.decision_id} · ${text(row,'decision_type')}`})) }] : []),
                    { name: 'correction_reason', label: 'Correction reason (when correcting)', maxLength: 2000 },
                    { name: 'source_provenance', label: 'Source and what staff observed', kind: 'textarea', required: true, maxLength: 2000 },
                ]} submitLabel="Record manual decision" onSubmit={input => action(() => insuranceApi.authorizations.decision(options, patientId, selectedId, { expected_version: currentVersion, ...input }))} note="Even an approved decision is a staff-recorded observation and does not establish insurer verification, cash or a posted balance." />}
                {access.priorAuthorizationsManage && claims.length > 0 && <InsuranceForm fields={[{ name: 'claim_id', label: 'Claim for this patient and association', kind: 'select', required: true, options: claims.map(row=>({value:String(row.id),label:`Claim #${row.id} · ${text(row,'status')}`})) }]} submitLabel="Link claim" onSubmit={input => action(() => insuranceApi.authorizations.linkClaim(options, patientId, selectedId, Number(input.claim_id)))} />}
                {access.priorAuthorizationsManage && <InsuranceForm fields={[{ name: 'reason', label: 'Cancellation reason', required: true, maxLength: 2000 }]} submitLabel="Cancel authorization" onSubmit={input => action(() => insuranceApi.authorizations.cancel(options, patientId, selectedId, currentVersion, String(input.reason)))} />}
                <InsuranceTimeline records={history} empty="No prior authorization history loaded." renderRecord={record => formatRecord(record, [['event_type', 'Event'], ['status', 'Local status'], ['decision_type', 'Reported decision'], ['source_provenance', 'Provenance'], ['actor_id', 'Staff actor'], ['created_at', 'Recorded at']])} />
                <p className="text-xs text-clinic-muted">Evidence linking is disabled by the backend insurance-evidence activation gate. No protected URLs are shown here.</p>
            </div>}
        </InsuranceCard>
    )
}

export default function PatientInsuranceWorkspace({ patient, notificationTarget = null }: { patient: Patient; notificationTarget?: { kind: 'insurance_claim' | 'prior_authorization'; id: number } | null }) {
    const { currentTenant, user } = useAuthSession()
    const access = useMemo(() => getInsurancePermissions(user), [user])
    const [associations, setAssociations] = useState<InsuranceRecord[]>([])
    const [insurers, setInsurers] = useState<InsuranceRecord[]>([])
    const [estimates, setEstimates] = useState<InsuranceRecord[]>([])
    const [documents, setDocuments] = useState<InsuranceRecord[]>([])
    const [activeAssociation, setActiveAssociation] = useState<number | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const patientId = patient.id
    const options = useMemo<InsuranceOptions | null>(() => currentTenant?.id ? { tenantId: currentTenant.id } : null, [currentTenant?.id])
    const { start: startPatientLoad } = useInsuranceRequest()
    const [notificationRecord, setNotificationRecord] = useState<InsuranceRecord | null>(null)
    const [notificationLoading, setNotificationLoading] = useState(false)
    const [notificationUnavailable, setNotificationUnavailable] = useState(false)
    const [notificationRetry, setNotificationRetry] = useState(0)
    const canReadNotificationTarget = notificationTarget?.kind === 'insurance_claim'
        ? access.claimsView
        : notificationTarget?.kind === 'prior_authorization' && access.priorAuthorizationsView
    const loadNotificationTarget = useCallback(async (signal: AbortSignal) => {
        if (!options || !notificationTarget || !canReadNotificationTarget) return
        setNotificationLoading(true)
        setNotificationUnavailable(false)
        setNotificationRecord(null)
        try {
            const scoped = { ...options, signal }
            const record = notificationTarget.kind === 'insurance_claim'
                ? await insuranceApi.claims.show(scoped, patient.id, notificationTarget.id)
                : await insuranceApi.authorizations.show(scoped, patient.id, notificationTarget.id)
            if (signal.aborted) return
            if (record.id === notificationTarget.id) setNotificationRecord(record)
            else setNotificationUnavailable(true)
        } catch {
            if (!signal.aborted) setNotificationUnavailable(true)
        } finally {
            if (!signal.aborted) setNotificationLoading(false)
        }
    }, [canReadNotificationTarget, notificationTarget, options, patient.id])
    useEffect(() => {
        if (!notificationTarget) return
        const controller = new AbortController()
        void loadNotificationTarget(controller.signal)
        return () => controller.abort()
    }, [loadNotificationTarget, notificationTarget, notificationRetry])

    const load = useCallback(async () => {
        if (!options || !access.patientView) { setAssociations([]); setLoading(false); return }
        const signal = startPatientLoad()
        const scoped = { ...options, signal }
        setError('')
        const read = (task: Promise<{ records: InsuranceRecord[] }>, apply: (rows: InsuranceRecord[]) => void) =>
            task.then(page => { if (!signal.aborted) apply(page.records) })
                .catch(failure => { if (!signal.aborted) apply([]); throw failure })
        const tasks: Array<Promise<unknown>> = [
            read(insuranceApi.patient.associations(scoped, patientId, { per_page: 100 }), rows => {
                setAssociations(rows)
                setActiveAssociation(previous => rows.some(row => row.id === previous) ? previous : rows[0]?.id ?? null)
            }),
        ]
        if (access.catalogView) tasks.push(read(insuranceApi.catalog.insurers(scoped, { active: true, per_page: 100 }), setInsurers))
        if (access.estimateView) tasks.push(read(insuranceApi.patient.estimates(scoped, patientId), setEstimates))
        if (access.patientDocumentsView) tasks.push(read(insuranceApi.patient.documents(scoped, patientId), setDocuments))
        const results = await Promise.allSettled(tasks)
        if (signal.aborted) return
        const failed = results.find(result => result.status === 'rejected')
        if (failed?.status === 'rejected') setError(errorText(failed.reason))
        setLoading(false)
    }, [access, options, patientId, startPatientLoad])
    useEffect(() => { void load() }, [load])

    if (!options) return <p role="status" className="rounded-md border border-dashed border-clinic-line p-5 text-sm text-clinic-muted">Insurance records require an active clinic session.</p>
    if (notificationTarget) {
        if (!canReadNotificationTarget) return <p role="alert" className="rounded-md border border-dashed border-clinic-line p-5 text-sm text-clinic-muted">This notification target is unavailable.</p>
        return <section aria-label="Insurance notification record" className="rounded-md border border-clinic-line bg-white p-5">
            <h2 className="text-base font-bold text-clinic-ink">{notificationTarget.kind === 'insurance_claim' ? 'Insurance claim status' : 'Prior authorization status'}</h2>
            {notificationLoading && <p role="status" className="mt-3 text-sm text-clinic-muted">Loading record…</p>}
            {notificationUnavailable && <div role="alert" className="mt-3"><p className="text-sm text-clinic-muted">This notification target is unavailable.</p><button type="button" className="mt-2 rounded border border-clinic-line px-3 py-2 text-sm" onClick={() => setNotificationRetry(value => value + 1)}>Retry</button></div>}
            {notificationRecord && <div className="mt-3 text-sm text-clinic-ink"><p>Record #{notificationRecord.id}</p><p className="mt-1">Current recorded status: {text(notificationRecord, 'status') || 'Not available'}</p><p className="mt-2 text-xs text-clinic-muted">This status is an operational record and does not confirm a payment.</p></div>}
        </section>
    }
    if (!access.patientView) return <p role="alert" className="rounded-md border border-rose-200 bg-clinic-rose p-5 text-sm text-rose-800">You do not have permission to view this patient&apos;s insurance records.</p>

    const createAssociation = async (input: Record<string, string | number | boolean | null>) => {
        const insurerId = input.insurer_id
        const unverifiedName = input.unverified_insurer_name
        if (Boolean(insurerId) === Boolean(unverifiedName)) throw new Error('Select a clinic insurer or enter an unverified insurer name, not both.')
        const payload = { ...input }
        if (insurerId) delete payload.unverified_insurer_name
        else delete payload.insurer_id
        await insuranceApi.patient.createAssociation(options, patientId, payload)
        await load()
    }

    return (
        <div className="space-y-5" aria-label={`Insurance for patient ${patientId}`}>
            <div className="rounded-md border border-clinic-line bg-clinic-sky p-4 text-sm text-clinic-ink">
                <strong>Insurance observations are not guarantees.</strong> Eligibility, benefit sources, estimate amounts, insurer decisions, remittances and receipt verifications are staff-entered records. They do not create cash, payments, patient credits or financial postings.
            </div>
            {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
            {access.patientManage && <InsuranceCard title="Add patient-insurer association" description="Insurance is optional. A provider-only association does not require a policy. Free-text insurer names remain unverified.">
                <InsuranceForm fields={[
                    ...(access.catalogView ? [{ name: 'insurer_id', label: 'Clinic insurer', kind: 'select' as const, options: insurers.map(row => ({ value: String(row.id), label: `${text(row, 'name')} (${text(row, 'code')})` })) }] : []),
                    { name: 'unverified_insurer_name', label: 'Unverified insurer name (if not selecting a clinic insurer)', maxLength: 255 },
                    { name: 'coverage_priority', label: 'Explicit coverage priority (optional)', kind: 'number', min: 1 },
                ]} submitLabel="Add association" onSubmit={createAssociation} note="The association is scoped to this patient and current clinic. List order does not imply primary or secondary coverage." />
            </InsuranceCard>}
            {loading ? <p role="status" className="rounded-md border border-clinic-line bg-white p-5 text-sm text-clinic-muted">Loading patient insurance…</p> : associations.length ? (
                <>
                    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Patient insurance associations">
                        {associations.map(row => <button key={row.id} role="tab" aria-selected={activeAssociation === row.id} className={`rounded-md border px-3 py-2 text-sm font-semibold ${activeAssociation === row.id ? 'border-clinic-blue bg-clinic-sky text-clinic-blue' : 'border-clinic-line bg-white text-clinic-ink'}`} onClick={() => setActiveAssociation(row.id)}>{text(row, 'insurer_name') || text(row, 'unverified_insurer_name') || `Association #${row.id}`}</button>)}
                    </div>
                    {associations.filter(row => row.id === activeAssociation).map(row => <PatientAssociationPanel key={`${currentTenant?.id}-${patientId}-${row.id}`} patientId={patientId} association={row} estimates={estimates} options={options} access={access} onChanged={load} />)}
                </>
            ) : <p role="status" className="rounded-md border border-dashed border-clinic-line bg-white p-8 text-center text-sm text-clinic-muted">No insurance associations have been recorded for this patient.</p>}
            {access.estimateView && <InsuranceCard title="Provisional estimate history" description="These immutable projections are informational and never confirm payer liability or change an invoice.">
                <InsuranceTimeline records={chronological(estimates)} empty="No estimate snapshots recorded." renderRecord={record => formatRecord(record, [['id', 'Estimate ID'], ['service_date', 'Service date'], ['treatment_description', 'Treatment'], ['gross_amount', 'Gross amount'], ['insurer_amount', 'Provisional insurer amount'], ['patient_amount', 'Provisional patient amount'], ['currency', 'Currency'], ['status', 'Estimate state'], ['stale', 'Stale snapshot'], ['superseded', 'Superseded snapshot'], ['recorded_at', 'Recorded at']])} />
                <p className="text-xs font-semibold text-amber-800">Provisional only · not a confirmed benefit, insurer liability, payment or receivable.</p>
            </InsuranceCard>}
            {access.patientDocumentsView && <InsuranceCard title="Protected insurance evidence" description="Only authorized clean metadata is shown. Document bytes are accessed through the authenticated private stream; no public or signed URLs are exposed.">
                <InsuranceTimeline records={documents} empty="No clean authorized insurance evidence is available." renderRecord={record => formatRecord(record, [['id', 'Document ID'], ['file_name', 'File name'], ['purpose', 'Purpose'], ['classification', 'Classification'], ['version', 'Version'], ['scan_status', 'Scanner status'], ['created_at', 'Recorded at']])} />
                <p className="text-xs text-clinic-muted">Insurance uploads and evidence linking remain disabled by the backend activation settings pending approved scanner and retention controls. This screen does not expose upload or link actions.</p>
            </InsuranceCard>}
        </div>
    )
}
