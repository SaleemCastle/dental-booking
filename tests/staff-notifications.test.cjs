const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const ts = require('typescript')

const compile = (file, imports) => {
    const filename = path.join(__dirname, '..', 'src', file)
    const { outputText } = ts.transpileModule(
        fs.readFileSync(filename, 'utf8'),
        {
            compilerOptions: {
                jsx: ts.JsxEmit.React,
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
                esModuleInterop: true,
            },
        },
    )
    const exports = {}
    new Function('exports', 'require', outputText)(
        exports,
        id => imports[id] ?? require(id),
    )
    return exports
}

const run = async () => {
    let response
    const calls = []
    const operationalReads = []
    const api = {
        apiRequestWithSignal: async (config, signal) => {
            calls.push({ config, signal })
            return response
        },
    }
    const inventory = {
        getInventoryPage: async (tenantId, view, page, filters, signal) => {
            operationalReads.push({ tenantId, view, page, filters, signal })
            return {
                records: [
                    view === 'reports/low-stock'
                        ? { item_id: Number(filters.item_id) }
                        : view === 'reports/expiry'
                        ? { lot_id: Number(filters.lot_id) }
                        : { id: Number(filters.id) },
                ],
            }
        },
        getInventoryDetail: async (tenantId, href, signal) => {
            operationalReads.push({ tenantId, href, signal })
            return { id: Number(href.match(/\/([1-9]\d*)$/)?.[1]) }
        },
    }
    const insurance = {
        authorizations: {
            show: async (options, patientId, id) => {
                operationalReads.push({
                    options,
                    patientId,
                    id,
                    kind: 'authorization',
                })
                return { id }
            },
        },
        claims: {
            show: async (options, patientId, id) => {
                operationalReads.push({ options, patientId, id, kind: 'claim' })
                return { id }
            },
        },
    }
    const service = compile('services/staff-notifications.ts', {
        '../lib/api': api,
        './inventory': inventory,
        './insurance': { insuranceApi: insurance },
    })
    const { signal } = new AbortController()
    const record = {
        id: 41,
        type: 'appointment.activity',
        target: { kind: 'appointment', id: 17 },
        created_at: '2026-12-03T14:00:00Z',
        read_at: null,
    }
    response = {
        data: [record],
        meta: { pagination: { currentPage: 2, lastPage: 3 } },
    }
    assert.deepEqual(
        await service.getStaffNotifications(8, 'unread', 2, signal),
        {
            records: [record],
            pagination: { currentPage: 2, lastPage: 3 },
        },
    )
    assert.deepEqual(calls[0], {
        config: {
            method: 'get',
            url: '/api/staff-notifications',
            headers: { 'X-Tenant-Id': 8 },
            params: { filter: 'unread', page: 2, per_page: 50 },
        },
        signal,
    })
    assert.equal(service.getNotificationAppointmentId(record), 17)
    for (const target of [
        { kind: 'task', id: 17 },
        { kind: 'appointment', id: '../17' },
        { kind: 'appointment', id: 0 },
    ]) {
        assert.equal(
            service.getNotificationAppointmentId({ ...record, target }),
            null,
        )
    }
    assert.equal(
        service.getNotificationAppointmentId({
            ...record,
            type: 'task.activity',
        }),
        null,
    )
    for (const [type, kind] of [
        ['message.received', 'conversation_thread'],
        ['task.assigned', 'task'],
        ['task.reassigned', 'task'],
        ['task.due_date_changed', 'task'],
    ]) {
        assert.deepEqual(
            service.getStaffNotificationTarget({
                ...record,
                type,
                target: { kind, id: 29 },
            }),
            { kind, id: 29 },
        )
    }
    assert.equal(
        service.getStaffNotificationTarget({
            ...record,
            type: 'message.received',
            target: { kind: 'task', id: 29 },
        }),
        null,
    )
    const operational = [
        [
            'inventory.low_stock',
            'inventory_item',
            31,
            '/api/inventory/reports/low-stock?item_id=31',
        ],
        [
            'inventory.lot_expiring',
            'inventory_lot',
            32,
            '/api/inventory/reports/expiry?lot_id=32',
        ],
        [
            'procurement.supplier_created',
            'supplier',
            33,
            '/api/procurement/suppliers?id=33',
        ],
        [
            'procurement.supplier_status_changed',
            'supplier',
            33,
            '/api/procurement/suppliers?id=33',
        ],
        [
            'procurement.purchase_order_created',
            'purchase_order',
            34,
            '/api/procurement/purchase-orders/34',
        ],
        [
            'procurement.purchase_order_replaced',
            'purchase_order',
            34,
            '/api/procurement/purchase-orders/34',
        ],
        [
            'procurement.supplier_receipt_recorded',
            'supplier_receipt',
            35,
            '/api/procurement/supplier-receipts/35',
        ],
        [
            'procurement.supplier_invoice_recorded',
            'supplier_invoice',
            36,
            '/api/procurement/supplier-invoices/36',
        ],
        [
            'insurance.prior_authorization_status_changed',
            'prior_authorization',
            37,
            '/api/patients/17/insurance-prior-authorizations/37',
        ],
        [
            'insurance.claim_status_changed',
            'insurance_claim',
            38,
            '/api/patients/17/insurance-claims/38',
        ],
    ]
    const operationalTargets = operational.map(([type, kind, id, href]) =>
        service.getStaffNotificationTarget({
            ...record,
            type,
            target: { kind, id, href },
        }),
    )
    assert.deepEqual(
        operationalTargets.map(target => target && [target.kind, target.id]),
        operational.map(([, kind, id]) => [kind, id]),
    )
    assert.equal(operationalTargets[8].patientId, 17)
    assert.equal(operationalTargets[9].patientId, 17)
    assert.equal(
        service.getStaffNotificationTarget({
            ...record,
            type: 'procurement.supplier_invoice_recorded',
            target: {
                kind: 'supplier_invoice',
                id: 36,
                href:
                    'https://example.test/api/procurement/supplier-invoices/36',
            },
        }),
        null,
    )
    assert.equal(
        service.getStaffNotificationTarget({
            ...record,
            type: 'insurance.claim_status_changed',
            target: {
                kind: 'insurance_claim',
                id: 38,
                href: '/api/patients/17/insurance-claims/39',
            },
        }),
        null,
    )
    assert.deepEqual(
        service.getOperationalWorkspaceRoute(operationalTargets[0]),
        {
            pathname: '/',
            query: {
                tab: 'stock',
                notificationView: 'reports/low-stock',
                notificationRecordId: '31',
            },
        },
    )
    assert.deepEqual(
        service.getOperationalWorkspaceRoute(operationalTargets[9]),
        {
            pathname: '/',
            query: {
                tab: 'patient_list',
                notificationPatientId: '17',
                notificationPatientTab: 'Insurance',
                notificationPatientSource: 'insurance_claim',
                notificationPatientRecordId: '38',
            },
        },
    )
    for (const target of operationalTargets)
        assert.equal(
            await service.recheckOperationalNotificationTarget(
                8,
                target,
                signal,
            ),
            true,
        )
    assert.deepEqual(
        operationalReads
            .slice(0, 3)
            .map(read => [read.tenantId, read.view, read.filters]),
        [
            [8, 'reports/low-stock', { item_id: '31' }],
            [8, 'reports/expiry', { lot_id: '32' }],
            [8, 'procurement/suppliers', { id: '33' }],
        ],
    )
    assert.equal(operationalReads.at(-1).options.tenantId, 8)
    response = { data: { unread_count: 0 } }
    assert.equal(await service.getStaffNotificationCount(8, signal), 0)
    response = { data: { count: 2 } }
    await assert.rejects(service.getStaffNotificationCount(8, signal))
    await service.markStaffNotificationRead(8, 41, signal)
    await service.markAllStaffNotificationsRead(8, signal)
    assert.deepEqual(calls.slice(-2), [
        {
            config: {
                method: 'post',
                url: '/api/staff-notifications/41/read',
                headers: { 'X-Tenant-Id': 8 },
            },
            signal,
        },
        {
            config: {
                method: 'post',
                url: '/api/staff-notifications/read-all',
                headers: { 'X-Tenant-Id': 8 },
            },
            signal,
        },
    ])

    const prefs = service.staffNotificationEvents.map(event => ({
        event,
        channel: 'in_app',
        enabled: true,
    }))
    response = { data: { preferences: prefs } }
    assert.deepEqual(
        await service.getStaffNotificationPreferences(8, signal),
        prefs,
    )
    assert.deepEqual(calls.at(-1), {
        config: {
            method: 'get',
            url: '/api/staff-notifications/preferences',
            headers: { 'X-Tenant-Id': 8 },
        },
        signal,
    })
    response = { data: { preference: { ...prefs[0], enabled: false } } }
    assert.deepEqual(
        await service.updateStaffNotificationPreference(
            42,
            { ...prefs[0], enabled: false },
            signal,
        ),
        { ...prefs[0], enabled: false },
    )
    assert.deepEqual(calls.at(-1), {
        config: {
            method: 'put',
            url: '/api/staff-notifications/preferences',
            headers: { 'X-Tenant-Id': 42 },
            data: { ...prefs[0], enabled: false },
        },
        signal,
    })
    response = { data: { preferences: prefs.slice(1) } }
    await assert.rejects(service.getStaffNotificationPreferences(8, signal))
    response = { data: { preference: { ...prefs[0], channel: 'push' } } }
    await assert.rejects(
        service.updateStaffNotificationPreference(
            8,
            { ...prefs[0], enabled: false },
            signal,
        ),
    )

    const sourceReads = []
    const scopedApi = {
        apiClient: {
            getData: async () => ({ thread: { id: 9, patient_id: null } }),
        },
        apiRequestWithSignal: async (config, requestSignal) => {
            sourceReads.push({ config, signal: requestSignal })
            if (config.url === '/api/tasks/29')
                return { data: { task: { id: 29 } } }
            return { data: { thread: { id: 9, patient_id: null } } }
        },
    }
    const messaging = compile('services/messaging.ts', {
        '../lib/api': scopedApi,
        '../lib/user-avatar': { getUserAvatarUrl: () => undefined },
    })
    const tasks = compile('services/tasks.ts', { '../lib/api': scopedApi })
    const thread = await messaging.getConversation(9, {
        clinicId: 42,
        signal,
    })
    assert.equal(thread.id, 9)
    assert.deepEqual(await tasks.getTask(29, { clinicId: 42, signal }), {
        id: 29,
    })
    assert.deepEqual(
        sourceReads.map(({ config }) => ({
            url: config.url,
            tenant: config.headers['X-Tenant-Id'],
        })),
        [
            { url: '/api/conversation-threads/9', tenant: 42 },
            { url: '/api/tasks/29', tenant: 42 },
        ],
    )
    await assert.rejects(
        tasks.getTask(30, { clinicId: 42, signal }),
        /identity does not match/,
    )

    const Center = compile('components/StaffNotificationCenter.tsx', {
        'next/router': { useRouter: () => ({ push: async () => true }) },
        '../lib/api': api,
        '../services/appointments': {},
        '../services/messaging': {},
        '../services/tasks': {},
        '../services/staff-notifications': service,
        './AppointmentDialog': {},
        './AppointmentSummary': {},
        './StaffNotificationPreferences': { default: () => null },
    }).default
    const html = renderToStaticMarkup(
        React.createElement(Center, {
            clinicId: 8,
            canMarkRead: false,
            canOpenAppointment: true,
            canOpenMessage: true,
            canOpenTask: true,
        }),
    )
    assert.match(
        html,
        /<button[^>]+type="button"[^>]+aria-label="Notifications"/,
    )
    assert.match(html, /aria-haspopup="dialog"/)
    assert.match(html, /aria-expanded="false"/)
    assert.doesNotMatch(html, /\d unread|Mark all read/)
    console.log('Staff notification component and API contract checks passed')
}

run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
