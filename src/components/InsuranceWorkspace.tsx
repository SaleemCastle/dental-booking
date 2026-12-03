import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { useAuthSession } from '../context/AuthSessionContext'
import { getInsurancePermissions } from '../lib/permissions'
import { insuranceApi, InsuranceRecord } from '../services/insurance'
import { formatRecord, InsuranceButton, InsuranceCard, InsuranceField, InsuranceForm, InsuranceTimeline, randomCommandKey, useInsuranceRequest } from './insurance/InsurancePrimitives'

const fields = (entries: Array<[string, string, InsuranceField['kind']?, boolean?]>): InsuranceField[] => entries.map(([name, label, kind, required]) => ({ name, label, kind, required }))
const message = (error: unknown) => error instanceof Error ? error.message : 'Insurance records are unavailable.'
const historyRecords = (value: unknown): InsuranceRecord[] => Array.isArray(value)
    ? value as InsuranceRecord[]
    : value && typeof value === 'object' && 'id' in value
        ? [value as InsuranceRecord]
        : []

function InsuranceCatalogManager({ options, access }: { options: { tenantId: number }; access: ReturnType<typeof getInsurancePermissions> }) {
    const [selectedInsurer, setInsurerId] = useState<number | null>(null)
    const [selectedPlan, setPlanId] = useState<number | null>(null)
    const [selectedVersionId, setVersionId] = useState<number | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const pending = useRef(false)
    const pageSize = { per_page: 100 }
    const cacheOptions = { shouldRetryOnError: false }
    const insurersPage = useSWR(access.catalogView ? ['insurance-catalog-insurers', options.tenantId] : null,
        () => insuranceApi.catalog.insurers(options, pageSize), cacheOptions)
    const insurers = insurersPage.error ? [] : insurersPage.data?.records ?? []
    const insurerId = insurers.find(row => row.id === selectedInsurer)?.id ?? insurers[0]?.id
    const plansPage = useSWR(insurerId ? ['insurance-catalog-plans', options.tenantId, insurerId] : null,
        () => insuranceApi.catalog.plans(options, insurerId!, pageSize), cacheOptions)
    const plans = plansPage.error ? [] : plansPage.data?.records ?? []
    const planId = plans.find(row => row.id === selectedPlan)?.id ?? plans[0]?.id
    const versionsPage = useSWR(planId ? ['insurance-catalog-versions', options.tenantId, planId] : null,
        () => insuranceApi.catalog.versions(options, planId!, pageSize), cacheOptions)
    const versions = versionsPage.error ? [] : versionsPage.data?.records ?? []
    const versionId = versions.find(row => row.id === selectedVersionId)?.id ?? versions[0]?.id
    const benefitsPage = useSWR(versionId ? ['insurance-catalog-benefits', options.tenantId, versionId] : null,
        () => insuranceApi.catalog.planBenefits(options, versionId!, pageSize), cacheOptions)
    const benefits = benefitsPage.error ? [] : benefitsPage.data?.records ?? []
    const selectedVersion = versions.find(row => row.id === versionId)
    const loadError = insurersPage.error ?? plansPage.error ?? versionsPage.error ?? benefitsPage.error
    const loading = !insurersPage.data || (insurerId && !plansPage.data) ||
        (planId && !versionsPage.data) || (versionId && !benefitsPage.data)
    const command = async (run: () => Promise<unknown>) => {
        if (pending.current) throw new Error('Wait for the current catalog change to finish.')
        pending.current = true
        setBusy(true)
        setError('')
        try {
            await run()
            await Promise.allSettled([insurersPage.mutate(), plansPage.mutate(), versionsPage.mutate(), benefitsPage.mutate()])
        } finally {
            pending.current = false
            setBusy(false)
        }
    }
    const buttonCommand = (run: () => Promise<unknown>) => void command(run).catch(failure => setError(message(failure)))
    const lifecycle = (version: InsuranceRecord, action: 'review' | 'publish') => <button type="button" disabled={busy} className="rounded border border-clinic-line px-3 py-2 text-sm font-semibold" onClick={() => buttonCommand(() => insuranceApi.catalog.versionCommand(options, version.id, action, Number(version.lock_version ?? 1)))}>{action === 'review' ? 'Review metadata' : 'Publish metadata version'}</button>
    if (!access.catalogView) return null
    return <InsuranceCard title="Insurance catalog" description="Tenant-scoped insurer, plan and version metadata. Catalog entries are staff-recorded; a published version is not a confirmed benefit or payer commitment.">
        {(error || loadError) && <p role="alert" className="rounded bg-clinic-rose p-3 text-sm text-rose-800">{error || message(loadError)}</p>}
        {loading && !loadError && <p role="status" className="text-sm text-clinic-muted">Loading insurance catalog…</p>}
        <InsuranceTimeline records={insurers} empty="No insurer catalog entries." renderRecord={row => <div className="space-y-2">{formatRecord(row, [['id','Insurer ID'], ['name','Insurer'], ['code','Code'], ['active','Active'], ['lock_version','Version'], ['created_at','Created']])}{access.catalogManage && <><InsuranceForm fields={[{name:'name',label:'Update insurer name',maxLength:255},{name:'active',label:'Active',kind:'boolean'}]} submitLabel="Update insurer" onSubmit={input=>{if(!Object.keys(input).length)throw new Error('Change a name or active state before saving.');return command(()=>insuranceApi.catalog.updateInsurer(options,Number(row.id),{...input,expected_version:Number(row.lock_version??1)}))}}/><InsuranceButton disabled={busy} onClick={()=>buttonCommand(()=>insuranceApi.catalog.archiveInsurer(options,Number(row.id),Number(row.lock_version??1)))}>Archive insurer</InsuranceButton></>}</div>} />
        {access.catalogManage && <InsuranceForm fields={[{name:'code',label:'Insurer code (uppercase)',required:true,maxLength:50,pattern:'[A-Z0-9][A-Z0-9_-]{0,49}'},{name:'name',label:'Insurer name',required:true,maxLength:255},{name:'active',label:'Active',kind:'boolean'}]} submitLabel="Add insurer" onSubmit={input => command(async()=>{const result=await insuranceApi.catalog.createInsurer(options,input);setInsurerId(result.id)})} />}
        <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold">Insurer<select className="mt-1 block w-full rounded border p-2" disabled={busy} value={insurerId ?? ''} onChange={event=>{setInsurerId(Number(event.target.value)||null);setPlanId(null);setVersionId(null)}}><option value="">Select insurer</option>{insurers.map(row=><option key={row.id} value={row.id}>{String(row.name)} ({String(row.code)})</option>)}</select></label>
            <label className="text-sm font-semibold">Plan<select className="mt-1 block w-full rounded border p-2" disabled={busy || !insurerId} value={planId ?? ''} onChange={event=>{setPlanId(Number(event.target.value)||null);setVersionId(null)}}><option value="">Select plan</option>{plans.map(row=><option key={row.id} value={row.id}>{String(row.name)} ({String(row.code)})</option>)}</select></label>
        </div>
        {insurerId && access.catalogManage && <InsuranceForm key={insurerId} fields={[{name:'code',label:'Plan code (uppercase)',required:true,maxLength:50,pattern:'[A-Z0-9][A-Z0-9_-]{0,49}'},{name:'name',label:'Plan name',required:true,maxLength:255},{name:'active',label:'Active',kind:'boolean'}]} submitLabel="Add plan to selected insurer" onSubmit={input=>command(async()=>{const result=await insuranceApi.catalog.createPlan(options,insurerId,input);setPlanId(result.id)})} />}
        {planId && <>
            <label className="block text-sm font-semibold">Plan version<select className="mt-1 block w-full rounded border p-2" disabled={busy || !planId} value={versionId ?? ''} onChange={event=>setVersionId(Number(event.target.value)||null)}><option value="">Select version</option>{versions.map(row=><option key={row.id} value={row.id}>{String(row.name)} · {String(row.status)} · v{String(row.lock_version??1)}</option>)}</select></label>
        <InsuranceTimeline records={plans} empty="No plans for this insurer." renderRecord={row=><div className="space-y-2">{formatRecord(row,[['id','Plan ID'],['name','Plan'],['code','Code'],['active','Active'],['lock_version','Version']])}{access.catalogManage&&<><InsuranceForm fields={[{name:'name',label:'Update plan name',maxLength:255},{name:'active',label:'Active',kind:'boolean'}]} submitLabel="Update plan" onSubmit={input=>{if(!Object.keys(input).length)throw new Error('Change a name or active state before saving.');return command(()=>insuranceApi.catalog.updatePlan(options,Number(row.id),{...input,expected_version:Number(row.lock_version??1)}))}}/><InsuranceButton disabled={busy} onClick={()=>buttonCommand(()=>insuranceApi.catalog.archivePlan(options,Number(row.id),Number(row.lock_version??1)))}>Archive plan</InsuranceButton></>}</div>} />
            <InsuranceTimeline records={versions} empty="No plan versions." renderRecord={row=>formatRecord(row,[['id','Version ID'],['name','Version name'],['currency','Currency'],['effective_from','Effective from'],['effective_to','Effective through'],['status','Lifecycle status'],['lock_version','Expected version']])} />
            {access.catalogManage && <InsuranceForm key={planId} fields={[{name:'name',label:'Version name',required:true,maxLength:255},{name:'currency',label:'Currency',required:true,maxLength:3,pattern:'[A-Z]{3}'},{name:'effective_from',label:'Effective from',kind:'date',required:true},{name:'effective_to',label:'Effective through (optional)',kind:'date'},{name:'source_reference',label:'Non-sensitive source reference',maxLength:255}]} submitLabel="Create draft version" onSubmit={input=>command(async()=>{const row=await insuranceApi.catalog.createVersion(options,planId,input);setVersionId(row.id)})} />}
        </>}
        {selectedVersion && <div className="space-y-3 rounded border border-clinic-line bg-clinic-canvas p-3"><h4 className="font-bold">Plan version #{selectedVersion.id}</h4><p className="text-sm">Status: {String(selectedVersion.status)} · version {String(selectedVersion.lock_version ?? 1)}</p><div className="flex flex-wrap gap-2">{access.catalogReview && selectedVersion.status === 'draft' && lifecycle(selectedVersion,'review')}{access.catalogPublish && selectedVersion.status === 'reviewed' && lifecycle(selectedVersion,'publish')}</div>
            {access.catalogManage && selectedVersion.status === 'draft' && <InsuranceForm key={`edit-${selectedVersion.id}-${selectedVersion.lock_version}`} fields={[{name:'name',label:'Version name',required:true,maxLength:255},{name:'currency',label:'Currency',required:true,maxLength:3,pattern:'[A-Z]{3}'},{name:'effective_from',label:'Effective from',kind:'date',required:true},{name:'effective_to',label:'Effective through (optional)',kind:'date'},{name:'source_reference',label:'Non-sensitive source reference',maxLength:255}]} submitLabel="Update draft version" onSubmit={input=>command(()=>insuranceApi.catalog.updateVersion(options,selectedVersion.id,{...input,expected_version:Number(selectedVersion.lock_version??1)}))} note="Editing uses the current optimistic lock version. Draft version metadata is editable; reviewed and published versions are immutable." />}
            {access.catalogManage && selectedVersion.status === 'draft' && <button type="button" disabled={busy} className="text-sm font-semibold text-rose-700 underline" onClick={()=>buttonCommand(()=>insuranceApi.catalog.withdrawVersion(options,selectedVersion.id,Number(selectedVersion.lock_version??1)))}>Withdraw unpublished version</button>}
            <InsuranceTimeline records={benefits} empty="No catalog benefit observations." renderRecord={row=>formatRecord(row,[['scope','Scope'],['category','Category'],['procedure_code','Procedure'],['coverage','Reported coverage'],['benefit_type','Reported type'],['percentage','Reported percentage'],['amount','Reported amount'],['currency','Currency'],['annual_limit','Reported annual cap'],['confirmation','Confirmation'],['recorded_at','Recorded at']])} />
            {access.catalogManage && selectedVersion.status === 'draft' && <InsuranceForm key={selectedVersion.id} fields={[
                {name:'scope',label:'Scope',kind:'select',required:true,options:['all','category','procedure'].map(value=>({value,label:value}))},{name:'category',label:'Category (category scope)',maxLength:255},{name:'procedure_code',label:'Procedure code (procedure scope)',maxLength:100},{name:'code_system',label:'Code system (procedure scope)',maxLength:100},
                {name:'coverage',label:'Reported coverage',kind:'select',required:true,options:['covered','excluded','unknown','unspecified'].map(value=>({value,label:value}))},{name:'benefit_type',label:'Reported benefit type',kind:'select',required:true,options:['percentage','fixed','unknown','unspecified'].map(value=>({value,label:value}))},{name:'percentage',label:'Percentage (percentage type)',pattern:'^(100(\\.0{1,2})?|[0-9]{1,2}(\\.[0-9]{1,2})?)$'},{name:'amount',label:'Fixed amount (fixed type)',pattern:'^\\d{1,12}(\\.\\d{1,2})?$'},
                {name:'annual_limit',label:'Reported annual cap (optional)',pattern:'^\\d{1,12}(\\.\\d{1,2})?$'},{name:'visit_limit',label:'Reported visit cap (optional)',pattern:'^\\d{1,12}(\\.\\d{1,2})?$'},{name:'procedure_limit',label:'Reported procedure cap (optional)',pattern:'^\\d{1,12}(\\.\\d{1,2})?$'},{name:'waiting_period_days',label:'Reported waiting period days',kind:'number',min:0},{name:'prior_authorization_required',label:'Prior authorization reported as required',kind:'boolean'},
                {name:'service_from',label:'Service period from',kind:'date'},{name:'service_to',label:'Service period through',kind:'date'},{name:'observed_at',label:'When source observation was recorded',kind:'datetime-local',required:true},{name:'provenance',label:'Source provenance (not verified)',kind:'textarea',required:true,maxLength:2000},{name:'reference',label:'Non-sensitive reference',maxLength:255},{name:'reason',label:'Reason for recording',kind:'textarea',required:true,maxLength:2000},
            ]} submitLabel="Record catalog benefit observation" onSubmit={input=>command(async()=>{const payload={...input,source:'insurer_plan',currency:selectedVersion.currency,expected_version:Number(selectedVersion.lock_version??1)};await insuranceApi.catalog.recordPlanBenefit(options,selectedVersion.id,payload)})} note="Benefit facts are unconfirmed source observations. Each write advances the version lock. Rules are not calculated, consumed, or treated as confirmed coverage." />}
        </div>}
    </InsuranceCard>
}

export default function InsuranceWorkspace() {
    const { user, currentTenant } = useAuthSession()
    const access = getInsurancePermissions(user)
    const tenantId = currentTenant?.id ?? 0
    const options = useMemo(() => ({ tenantId }), [tenantId])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [insurers, setInsurers] = useState<InsuranceRecord[]>([])
    const [remittances, setRemittances] = useState<InsuranceRecord[]>([])
    const [receipts, setReceipts] = useState<InsuranceRecord[]>([])
    const [selectedReceipt, setSelectedReceipt] = useState<InsuranceRecord | null>(null)
    const [receiptHistory, setReceiptHistory] = useState<InsuranceRecord[]>([])
    const [obligations, setObligations] = useState<InsuranceRecord[]>([])
    const [report, setReport] = useState<InsuranceRecord | null>(null)
    const [from, setFrom] = useState('')
    const [through, setThrough] = useState('')
    const { start: startPageLoad } = useInsuranceRequest()
    const { start: startReceipt } = useInsuranceRequest()
    const { start: startReport, cancel: cancelReport } = useInsuranceRequest()
    const requestedReceipt = useRef<number | null>(null)
    const reload = useCallback(async () => {
        setLoading(true); setError('')
        const signal = startPageLoad()
        const scoped = { ...options, signal }
        const read = (task: Promise<{ records: InsuranceRecord[] }>, apply: (rows: InsuranceRecord[]) => void) =>
            task.then(page => { if (!signal.aborted) apply(page.records) })
                .catch(failure => { if (!signal.aborted) apply([]); throw failure })
        const work: Array<Promise<unknown>> = []
        if (access.catalogView && access.receiptsRecord) work.push(read(insuranceApi.catalog.insurers(scoped, { per_page: 100 }), setInsurers))
        if (access.remittancesView) work.push(read(insuranceApi.remittances.list(scoped), setRemittances))
        if (access.receiptsView) work.push(read(insuranceApi.receipts.list(scoped), setReceipts))
        if (access.obligationsView) work.push(read(insuranceApi.obligations.list(scoped), setObligations))
        const results = await Promise.allSettled(work)
        if (signal.aborted) return
        const failed = results.find(item => item.status === 'rejected')
        if (failed?.status === 'rejected') setError(message(failed.reason))
        setLoading(false)
    }, [access.catalogView, access.obligationsView, access.receiptsRecord, access.receiptsView, access.remittancesView, options, startPageLoad])
    useEffect(() => { if (tenantId) void reload(); else setLoading(false) }, [reload, tenantId])
    const section = (title: string, description: string, content: React.ReactNode) => <InsuranceCard title={title} description={description}>{content}</InsuranceCard>
    const refreshAfter = async (run: () => Promise<unknown>) => { setError(''); await run(); await reload() }
    const openReceipt = async (row: InsuranceRecord) => {
        requestedReceipt.current = row.id
        const signal = startReceipt()
        setError('')
        setSelectedReceipt(null)
        setReceiptHistory([])
        try {
            const response = await insuranceApi.receipts.show({ ...options, signal }, row.id)
            if (signal.aborted) return
            const data = response.data as InsuranceRecord
            setSelectedReceipt(row)
            setReceiptHistory(historyRecords(data.verifications ?? data.verification_history ?? data.history ?? data.verification))
        } catch (failure) { if (!signal.aborted) setError(message(failure)) }
    }
    const changeReportDate = (update: (value: string) => void, value: string) => {
        cancelReport()
        setReport(null)
        update(value)
    }
    const reportRun = async () => {
        const signal = startReport()
        setReport(null)
        if (!from || !through || from > through) { setError('Choose a valid inclusive date range.'); return }
        try {
            setError('')
            const response = await insuranceApi.report({ ...options, signal }, from, through)
            if (!signal.aborted) setReport(response.data)
        } catch (failure) { if (!signal.aborted) setError(message(failure)) }
    }
    if (!tenantId) return <div className="p-6"><p role="status">Select a clinic to view insurance records.</p></div>
    return <div className="space-y-5 p-4 sm:p-6">
        <header><h1 className="text-2xl font-extrabold text-clinic-ink">Insurance</h1><p className="mt-1 text-sm text-clinic-muted">Clinic {currentTenant?.name ?? `#${tenantId}`} · manual staff records only</p></header>
        {access.patientView && (
            <InsuranceCard title="Patient insurance" description="Open a patient and select their Insurance tab to view coverage.">
                <Link href={{ pathname: '/', query: { tab: 'patient_list' } }} className="text-sm font-semibold text-clinic-blue underline">
                    Open patient list
                </Link>
            </InsuranceCard>
        )}
        {error && <p role="alert" className="rounded border border-rose-200 bg-clinic-rose p-3 text-sm text-rose-800">{error}</p>}
        {loading && <p role="status" className="rounded border border-clinic-line bg-white p-4 text-sm">Loading clinic insurance records…</p>}
        {access.catalogView && <InsuranceCatalogManager options={options} access={access} />}
        {access.remittancesView && section('Remittance advice', 'Manually recorded insurer advice. Advice is not cash received and does not post financial activity.', <>
            <InsuranceTimeline records={remittances} empty="No remittance advice recorded." renderRecord={row => formatRecord(row, [['id','Advice ID'], ['external_reference','Reference'], ['advice_date','Advice date'], ['communication_channel','Channel'], ['source_provenance','Staff provenance'], ['currency','Currency'], ['created_at','Recorded at'], ['corrects_remittance_id','Corrects advice']])} />
        </>)}
        {access.receiptsView && section('Insurer receipt records', 'Nonposting receipt records and staff verification history. Verification does not confirm a bank deposit or create a payment.', <>
            <InsuranceTimeline records={receipts} empty="No insurer receipt records." renderRecord={row => <div className="space-y-2">{formatRecord(row, [['id','Receipt ID'], ['received_on','Reported received date'], ['amount','Reported amount'], ['currency','Currency'], ['status','Status'], ['financial_posted','Financial posting'], ['created_at','Recorded at']])}<button type="button" className="text-sm font-bold text-clinic-blue underline" onClick={() => void openReceipt(row as InsuranceRecord)}>Open receipt verification history</button></div>} />
            {access.receiptsRecord && access.catalogView && <InsuranceForm fields={[
                {name:'insurer_id',label:'Clinic insurer',kind:'select',required:true,options:insurers.map(row=>({value:String(row.id),label:`${String(row.name)} (${String(row.code)})`}))},
                {name:'received_on',label:'Reported receipt date',kind:'date',required:true},{name:'channel',label:'Manual channel',kind:'select',required:true,options:['portal','email','fax','paper','phone','bank_statement','other'].map(value=>({value,label:value}))},{name:'source_provenance',label:'Evidence and provenance',kind:'textarea',required:true,maxLength:2000},{name:'amount',label:'Reported amount',required:true,pattern:'^(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?$'},{name:'currency',label:'Currency',required:true,maxLength:3,pattern:'[A-Z]{3}'}
            ]} submitLabel="Record nonposting receipt" onSubmit={input => refreshAfter(() => insuranceApi.receipts.create(options, input, randomCommandKey()))} note="Recording is not verification, payment, allocation, or posting." />}
            {access.receiptsRecord && !access.catalogView && <p className="text-xs text-clinic-muted">Receipt entry needs a clinic insurer selector. Grant insurance catalog view to expose only authorized tenant insurer choices.</p>}
            {selectedReceipt && <div className="space-y-3 rounded border border-clinic-line bg-clinic-canvas p-3"><h4 className="text-sm font-bold">Receipt #{selectedReceipt.id} · verification history</h4><InsuranceTimeline records={receiptHistory} empty="No staff verification observation recorded." renderRecord={row => formatRecord(row, [['verification_method','Method'], ['provenance','Provenance'], ['observed_amount','Observed amount'], ['observed_currency','Observed currency'], ['actor_id','Staff actor'], ['created_at','Recorded at']])} />
                {access.receiptsVerify && !receiptHistory.length && <InsuranceForm key={selectedReceipt.id} fields={[{name:'verification_method',label:'How staff verified this observation',kind:'select',required:true,options:['bank_statement','deposit_record','insurer_confirmation','other'].map(value=>({value,label:value}))},{name:'provenance',label:'Verification provenance',kind:'textarea',required:true,maxLength:2000},{name:'observed_amount',label:`Observed amount (must exactly match ${String(selectedReceipt.amount)})`,required:true,pattern:'^(?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,2})?$'},{name:'observed_currency',label:`Observed currency (must match ${String(selectedReceipt.currency)})`,required:true,maxLength:3,pattern:'[A-Z]{3}'}]} submitLabel="Record nonposting verification" onSubmit={async input=>{await insuranceApi.receipts.verify(options, selectedReceipt.id, input); if (requestedReceipt.current === selectedReceipt.id) await openReceipt(selectedReceipt); await reload()}} note="The backend accepts a verification only when its amount and currency match this selected receipt. This is staff-entered evidence; it is not a bank confirmation, payment, or allocation." />}</div>}
            </>)}
        {access.obligationsView && section('Insurer obligation proposals', 'Explicit clinic proposals and approvals. Approval does not mutate invoices, receivables, balances, or payments.', <InsuranceTimeline records={obligations} empty="No insurer obligation proposals." renderRecord={row => <div className="space-y-2">{formatRecord(row, [['id','Proposal ID'], ['proposed_amount','Proposed amount'], ['currency','Currency'], ['status','Proposal status'], ['approval_reason','Approval record'], ['created_at','Proposed at']])}{access.obligationsApprove && row.status === 'proposed' && <InsuranceForm fields={[{name:'approval_reason',label:'Reason for approving exact proposed amount',required:true,maxLength:2000}]} submitLabel="Approve proposal" onSubmit={input => refreshAfter(() => insuranceApi.obligations.approve(options, Number(row.id), String(input.approval_reason), randomCommandKey()))} />}</div>} />)}
        {access.reportsView && section('Aggregate insurance activity', 'Counts only for the selected inclusive date range; no patient identifiers or financial totals are returned.', <div className="space-y-3"><div className="flex flex-wrap items-end gap-3"><label className="text-sm">From <input type="date" value={from} onChange={event=>changeReportDate(setFrom, event.target.value)} className="ml-2 rounded border p-2" /></label><label className="text-sm">Through <input type="date" value={through} onChange={event=>changeReportDate(setThrough, event.target.value)} className="ml-2 rounded border p-2" /></label><button type="button" onClick={()=>void reportRun()} className="rounded bg-clinic-blue px-4 py-2 text-sm font-bold text-white">Load report</button></div>{report && formatRecord(report, Object.keys(report).filter(key=>typeof report[key]==='number' || typeof report[key]==='string').map(key=>[key,key.replaceAll('_',' ')]))}</div>)}
        {!Object.entries(access).some(([key,value])=>key!=='has' && value===true) && <p role="status" className="rounded border border-clinic-line bg-white p-5">Your clinic role has no insurance workflow permissions.</p>}
    </div>
}
