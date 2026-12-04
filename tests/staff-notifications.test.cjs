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
    const api = {
        apiRequestWithSignal: async (config, signal) => {
            calls.push({ config, signal })
            return response
        },
    }
    const service = compile('services/staff-notifications.ts', {
        '../lib/api': api,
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

    const Center = compile('components/StaffNotificationCenter.tsx', {
        '../lib/api': api,
        '../services/appointments': {},
        '../services/staff-notifications': service,
        './AppointmentDialog': {},
        './AppointmentSummary': {},
    }).default
    const html = renderToStaticMarkup(
        React.createElement(Center, {
            clinicId: 8,
            canMarkRead: false,
            canOpenAppointment: true,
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
