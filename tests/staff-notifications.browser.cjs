const assert = require('node:assert/strict')
const { openBrowser } = require('./browser-session.cjs')

const origin = process.env.NOTIFICATIONS_TEST_URL || 'http://localhost:3000'
const apiOrigin = new URL(
    process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:10000',
).origin
const configuredOrigin = new URL(
    process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:10000',
).origin
if (
    process.env.NOTIFICATIONS_TEST_API_URL &&
    new URL(process.env.NOTIFICATIONS_TEST_API_URL).origin !== configuredOrigin
) {
    throw new Error(
        `Notification browser harness origin does not match Next.js backend origin: ${process.env.NOTIFICATIONS_TEST_API_URL} vs ${process.env.NEXT_PUBLIC_BACKEND_URL}`,
    )
}
const inbox = '/api/staff-notifications'
const preferencePath = `${inbox}/preferences`
const preferenceEvents = [
    'appointment.activity',
    'message.received',
    'task.assigned',
    'task.reassigned',
    'task.due_date_changed',
    'inventory.low_stock',
    'inventory.lot_expiring',
    'procurement.supplier_created',
    'procurement.supplier_status_changed',
    'procurement.purchase_order_created',
    'procurement.purchase_order_replaced',
    'procurement.supplier_receipt_recorded',
    'procurement.supplier_invoice_recorded',
    'insurance.prior_authorization_status_changed',
    'insurance.claim_status_changed',
]
const grants = [
    'staff_notifications.view',
    'staff_notifications.mark_read',
    'appointments.view',
    'dashboard.view',
    'tasks.view',
    'messages.view',
    'messaging.internal.view',
    'patients.view',
    'inventory_reports.view',
    'supplier_invoices.view',
    'insurance_claims.view',
]
const timestamp = '2026-12-03T14:00:00.000000Z'
const record = (id, target = 17) => ({
    id,
    type: 'appointment.activity',
    target: { kind: 'appointment', id: target },
    created_at: timestamp,
    read_at: null,
})
const records = {
    37: Array.from({ length: 51 }, (_, index) => record(51 - index)),
    42: [record(51, 20)],
}
const clinic = id => ({
    id,
    name: `Clinic ${id}`,
    slug: `clinic-${id}`,
    active: true,
})
const deferred = () => {
    let release
    const done = new Promise(resolve => (release = resolve))
    return { done, release }
}

let clinicId = 37
let permissions = grants
let inboxStatus
let countStatus
let writeStatus
let appointmentStatus
let messageStatus
let taskStatus
let operationalStatus
let preferenceStatus
let preferenceWriteStatus
const preferences = Object.fromEntries(
    [37, 42].map(id => [
        id,
        preferenceEvents.map(event => ({
            event,
            channel: 'in_app',
            enabled: true,
        })),
    ]),
)
const preferenceWrites = []
let hold
let delayed = []
const writes = []
const reads = []
const operationalReads = []
let browser

const serve = async ({ method, url, headers, rawPostData }) => {
    if (url.pathname === '/api/user')
        return {
            data: {
                id: 91,
                name: 'Staff member',
                current_tenant_id: clinicId,
                email_verified_at: timestamp,
                roles: [{ id: 7, slug: 'admin' }],
                permissions,
            },
        }
    if (url.pathname === '/api/tenants')
        return { data: { tenants: [clinic(37), clinic(42)] } }
    if (url.pathname === '/api/patients' && method === 'GET')
        return {
            data: [],
            meta: { pagination: { currentPage: 1, lastPage: 1, total: 0 } },
        }
    if (url.pathname === '/api/patients/9' && method === 'GET')
        return {
            data: {
                patient: {
                    id: 9,
                    firstName: 'Synthetic',
                    lastName: 'Patient',
                    appointments: '',
                    streetAddress: '',
                    town: '',
                    city: '',
                    sex: 'Other',
                    notes: '',
                    created_at: timestamp,
                    updated_at: timestamp,
                },
            },
        }
    if (url.pathname === '/api/inventory/reports/low-stock') {
        operationalReads.push({
            path: url.pathname,
            clinic: Number(
                Object.entries(headers).find(
                    ([name]) => name.toLowerCase() === 'x-tenant-id',
                )?.[1],
            ),
        })
        assert.equal(url.searchParams.get('item_id'), '81')
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.equal(requestClinic, clinicId)
        if (operationalStatus)
            return {
                status: operationalStatus,
                message: 'Private inventory record',
            }
        return { data: [{ item_id: 81 }] }
    }
    if (url.pathname === '/api/procurement/supplier-invoices/83') {
        operationalReads.push({
            path: url.pathname,
            clinic: Number(
                Object.entries(headers).find(
                    ([name]) => name.toLowerCase() === 'x-tenant-id',
                )?.[1],
            ),
        })
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.equal(requestClinic, clinicId)
        if (operationalStatus)
            return {
                status: operationalStatus,
                message: 'Private invoice reference',
            }
        return { data: { id: 83 } }
    }
    if (url.pathname === '/api/patients/9/insurance-claims/84') {
        operationalReads.push({
            path: url.pathname,
            clinic: Number(
                Object.entries(headers).find(
                    ([name]) => name.toLowerCase() === 'x-tenant-id',
                )?.[1],
            ),
        })
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.equal(requestClinic, clinicId)
        if (operationalStatus)
            return {
                status: operationalStatus,
                message: 'Private patient record',
            }
        return { data: { claim: { id: 84, status: 'submitted' } } }
    }
    if (url.pathname === '/api/appointments')
        return { data: { appointments: [] } }
    if (url.pathname === '/api/dentists') return { data: { dentists: [] } }
    if (url.pathname === '/api/appointment-locations')
        return { data: { rooms: [] } }
    if (url.pathname === '/api/users') return { data: { users: [] } }
    if (url.pathname === '/api/dashboard/summary')
        return {
            data: {
                bookedToday: 0,
                waitingRoom: 0,
                treatmentsDone: 0,
                unpaidInvoiceAmount: 0,
                collectionRate: 0,
                todayAppointments: [],
                staffWorklist: [],
            },
        }
    if (url.pathname === preferencePath) {
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.ok(
            [37, 42].includes(requestClinic),
            'Preference calls stay scoped to a clinic',
        )
        if (method === 'GET') {
            if (preferenceStatus)
                return {
                    status: preferenceStatus,
                    message: 'Preference access denied',
                }
            const result = { data: { preferences: preferences[requestClinic] } }
            if (
                hold?.clinic === requestClinic &&
                hold.paths.includes(url.pathname)
            ) {
                delayed.push(url.pathname)
                await hold.gate.done
            }
            return result
        }
        assert.equal(method, 'PUT')
        const preference = JSON.parse(rawPostData)
        assert.equal(preference.channel, 'in_app')
        preferenceWrites.push({ clinic: requestClinic, preference })
        if (preferenceWriteStatus) {
            if (preferenceWriteStatus === 409) {
                preferences[requestClinic] = preferences[
                    requestClinic
                ].map(item =>
                    item.event === preference.event
                        ? { ...item, enabled: true }
                        : item,
                )
            }
            return {
                status: preferenceWriteStatus,
                message: 'Preference update rejected',
            }
        }
        preferences[requestClinic] = preferences[requestClinic].map(item =>
            item.event === preference.event ? preference : item,
        )
        return { data: { preference } }
    }
    if (url.pathname === '/api/tasks')
        return {
            data: { tasks: [] },
            meta: { pagination: { currentPage: 1, lastPage: 1, total: 0 } },
        }
    if (url.pathname.startsWith('/api/conversation-threads')) {
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        if (
            method !== 'OPTIONS' &&
            /^\/api\/conversation-threads\/[1-9]\d*$/.test(url.pathname)
        )
            assert.ok(
                [37, 42].includes(requestClinic),
                'Conversation detail reads stay pinned to a clinic',
            )
        const threadId = Number(url.pathname.split('/')[3])
        if (url.pathname === '/api/conversation-threads')
            return {
                data: {
                    threads: [
                        {
                            id: 501,
                            subject: 'Internal thread',
                            patient_id: null,
                            use_case: 'internal',
                            participants: [],
                        },
                    ],
                },
            }
        if (url.pathname.endsWith('/messages'))
            return {
                data: { messages: [] },
                meta: { pagination: { currentPage: 1, lastPage: 1 } },
            }
        assert.equal(threadId, 501)
        if (messageStatus)
            return { status: messageStatus, message: 'Private thread details' }
        const result = {
            data: {
                thread: {
                    id: threadId,
                    subject: `Internal thread clinic ${requestClinic}`,
                    patient_id: null,
                    use_case: 'internal',
                    participants: [],
                },
            },
        }
        if (
            hold?.clinic === requestClinic &&
            hold.paths.includes(url.pathname)
        ) {
            delayed.push(url.pathname)
            await hold.gate.done
        }
        return result
    }
    if (url.pathname.startsWith('/api/tasks/')) {
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.ok(
            [37, 42].includes(requestClinic),
            'Task reads stay pinned to a clinic',
        )
        const taskId = Number(url.pathname.split('/').pop())
        assert.equal(taskId, 701)
        if (taskStatus)
            return { status: taskStatus, message: 'Private task details' }
        const result = {
            data: {
                task: {
                    id: taskId,
                    patient_id: null,
                    appointment_id: null,
                    assignee_id: 91,
                    due_date: '2026-12-10',
                    priority: 'normal',
                    status: 'pending',
                    description: `Authorized task clinic ${requestClinic}`,
                    patientName: null,
                    assigneeName: 'Staff member',
                    appointmentStartsAt: null,
                    is_overdue: false,
                    completed_at: null,
                    created_at: timestamp,
                    updated_at: timestamp,
                },
            },
        }
        if (
            hold?.clinic === requestClinic &&
            hold.paths.includes(url.pathname)
        ) {
            delayed.push(url.pathname)
            await hold.gate.done
        }
        return result
    }
    if (
        url.pathname.startsWith(inbox) ||
        url.pathname.startsWith('/api/appointments/')
    ) {
        const requestClinic = Number(
            Object.entries(headers).find(
                ([name]) => name.toLowerCase() === 'x-tenant-id',
            )?.[1],
        )
        assert.ok(
            records[requestClinic],
            'Each request pins the verified clinic',
        )
        const entries = records[requestClinic]
        const count = () => entries.filter(row => row.read_at === null).length
        if (method === 'POST') {
            assert.ok(!rawPostData, 'Mark-read requests have empty bodies')
            writes.push({ path: url.pathname, clinic: requestClinic })
            if (writeStatus)
                return { status: writeStatus, message: 'Private source name' }
            if (url.pathname === `${inbox}/read-all`) {
                const marked_count = count()
                entries.forEach(row => (row.read_at ||= timestamp))
                // The server reports a new arrival after the bulk cutoff.
                entries.unshift(record(52))
                return { data: { marked_count, unread_count: count() } }
            }
            const row = entries.find(
                item => url.pathname === `${inbox}/${item.id}/read`,
            )
            assert.ok(row, 'The single-read URL addresses an inbox row ID')
            row.read_at ||= timestamp
            return { data: { id: row.id, read_at: row.read_at } }
        }
        assert.equal(method, 'GET')
        reads.push({ path: url.pathname, clinic: requestClinic })
        let result
        if (url.pathname === inbox) {
            const filter = url.searchParams.get('filter')
            const page = Number(url.searchParams.get('page'))
            assert.ok(['all', 'unread'].includes(filter) && page >= 1)
            assert.equal(url.searchParams.get('per_page'), '50')
            const visible =
                filter === 'all'
                    ? entries
                    : entries.filter(row => row.read_at === null)
            const data = visible.slice((page - 1) * 50, page * 50)
            const lastPage = Math.max(1, Math.ceil(visible.length / 50))
            result = inboxStatus
                ? { status: inboxStatus }
                : {
                      data,
                      meta: {
                          pagination: {
                              currentPage: page,
                              perPage: 50,
                              total: visible.length,
                              lastPage,
                              from: data.length ? (page - 1) * 50 + 1 : null,
                              to: data.length
                                  ? (page - 1) * 50 + data.length
                                  : null,
                              hasMorePages: page < lastPage,
                          },
                      },
                  }
        } else if (url.pathname === `${inbox}/unread-count`) {
            result = countStatus
                ? { status: countStatus }
                : { data: { unread_count: count() } }
        } else {
            const id = Number(url.pathname.split('/').pop())
            assert.ok(entries.some(row => row.target.id === id))
            result = appointmentStatus
                ? { status: appointmentStatus, message: 'Private source name' }
                : {
                      data: {
                          appointment: {
                              id,
                              patient_id: 9,
                              dentist_id: 8,
                              patientName: `Synthetic patient ${requestClinic}`,
                              appointment_date_time: timestamp,
                              status: 'scheduled',
                          },
                      },
                  }
        }
        if (
            hold?.clinic === requestClinic &&
            hold.paths.includes(url.pathname)
        ) {
            delayed.push(url.pathname)
            await hold.gate.done
        }
        return result
    }
    throw new Error(`Unexpected API request: ${method} ${url.pathname}`)
}

;(async () => {
    browser = await openBrowser({ origin, apiOrigin, onRequest: serve })
    const { send, wait, evaluate, click, delay } = browser
    const backendOrigin = await evaluate(
        'window.__NEXT_DATA__?.runtimeConfig?.publicRuntimeConfig?.backendUrl ?? null',
    )
    const browserOrigin = await evaluate(
        'document.querySelector("script[src*=\\"_next\\"]")?.src ?? location.origin',
    )
    const observedBackendRequests = browser.observedRequests.filter(
        request => new URL(request.url).origin !== origin,
    )
    console.log(
        `Browser runtime ${JSON.stringify({
            pageOrigin: origin,
            configuredBackendOrigin: apiOrigin,
            backendRequestSample: observedBackendRequests[0]?.url,
            emittedPublicRuntimeConfig: backendOrigin,
            loadedPageScript: browserOrigin,
        })}`,
    )
    const actualBackendOrigin = observedBackendRequests[0]
        ? new URL(observedBackendRequests[0].url).origin
        : apiOrigin
    assert.equal(actualBackendOrigin, apiOrigin)
    browser.setStep('session and server unread badge')
    const text = value =>
        `document.body.innerText.includes(${JSON.stringify(value)})`
    const bell = `document.querySelector('button[aria-label^="Notifications"]')`
    const focused = value =>
        `document.activeElement.getAttribute('aria-label') === ${JSON.stringify(
            value,
        )}`
    const rowCount = count =>
        `document.querySelectorAll('[role=dialog] li').length === ${count}`
    const key = async (name, code) => {
        for (const type of ['rawKeyDown', 'keyUp']) {
            await send('Input.dispatchKeyEvent', {
                type,
                key: name,
                code: name,
                windowsVirtualKeyCode: code,
            })
        }
    }
    const refreshSession = () =>
        evaluate("window.dispatchEvent(new Event('api:forbidden'))")
    const waitForDelayed = async (...paths) => {
        for (let attempt = 0; attempt < 100; attempt++) {
            if (paths.every(path => delayed.includes(path))) return
            await delay(100)
        }
        assert.fail(`Expected delayed requests for ${paths.join(', ')}`)
    }

    await send('Page.navigate', { url: `${origin}/?tab=calendar` })
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 51 unread'`,
        30000,
    )
    assert.ok(
        browser.observedRequests.some(
            request => new URL(request.url).origin === apiOrigin,
        ),
        `Browser issued API requests to effective origin ${apiOrigin}`,
    )
    await evaluate(`${bell}.focus()`)
    await evaluate(`${bell}.click()`)
    browser.setStep('open notification dialog with keyboard')
    await wait(
        "document.querySelector('[role=dialog]')?.getAttribute('aria-modal') === 'true'",
    )
    const focusedOnOpen = await evaluate(
        'document.activeElement?.closest?.(\'[role="dialog"]\') !== null',
    )
    assert.equal(
        focusedOnOpen,
        true,
        'Initial focus is within the visible dialog',
    )
    await key('Tab', 9)
    await wait(
        'document.activeElement?.closest?.(\'[role="dialog"]\') !== null',
    )
    assert.equal(
        await evaluate(
            'document.querySelector(\'[role="dialog"]\').contains(document.activeElement)',
        ),
        true,
        'Keyboard focus remains inside the dialog',
    )
    browser.setStep('feed pagination')
    await wait(text('Page 1 of 2'))
    await click('Next')
    await wait(text('Page 2 of 2'))
    await wait(rowCount(1))
    await click('Unread')
    browser.setStep('unread filter')
    await wait(text('Page 1 of 2'))
    await wait(
        "Array.from(document.querySelectorAll('[role=dialog] button[aria-pressed=true]')).some(button => button.textContent.trim() === 'Unread')",
    )
    await click('Open')
    browser.setStep('open appointment target')
    await wait(text('Synthetic patient 37'))
    assert.equal(writes.length, 0, 'Opening is read-only')
    await click('Back to notifications')
    await wait("document.activeElement?.textContent.trim() === 'Open'")

    appointmentStatus = 403
    await click('Open')
    await wait(text('This notification target is unavailable.'))
    assert.equal(await evaluate(text('Private source name')), false)
    assert.equal(await evaluate(text('Synthetic patient 37')), false)
    await click('Back to notifications')
    appointmentStatus = 404
    await click('Open')
    await wait(text('This notification target is unavailable.'))
    assert.equal(await evaluate(text('Retry appointment')), false)
    await click('Back to notifications')
    appointmentStatus = undefined

    browser.setStep('notification preferences and clinic-scoped updates')
    await click('Preferences')
    await wait(text('Low stock alerts'))
    await wait(
        text(
            'Available channel: In app. Push notifications are not available.',
        ),
    )
    assert.equal(
        await evaluate(
            "document.querySelectorAll('[role=dialog] input[type=checkbox]').length",
        ),
        15,
    )
    assert.equal(
        await evaluate(
            "Array.from(document.querySelectorAll('[role=dialog] input[type=checkbox]')).some(input => input.getAttribute('aria-label')?.includes('push'))",
        ),
        false,
    )
    await evaluate(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').click()',
    )
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === false',
    )
    assert.deepEqual(preferenceWrites.at(-1), {
        clinic: 37,
        preference: {
            event: 'inventory.low_stock',
            channel: 'in_app',
            enabled: false,
        },
    })
    preferenceWriteStatus = 409
    await evaluate(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').click()',
    )
    await wait(text('This preference changed elsewhere.'))
    await click('Reload preferences')
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === true',
    )
    preferenceWriteStatus = 500
    await evaluate(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').click()',
    )
    await wait(text('The preference could not be saved.'))
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === true',
    )
    preferenceWriteStatus = undefined
    preferenceStatus = 500
    await click('Inbox')
    await click('Preferences')
    await wait(text('Preferences could not be loaded.'))
    await click('Retry preferences')
    preferenceStatus = undefined
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === true',
    )
    preferenceStatus = 403
    await click('Inbox')
    await click('Preferences')
    await wait(
        text('Notification preferences are unavailable for your account.'),
    )
    preferenceStatus = undefined
    await click('Check access')
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === true',
    )
    await click('Inbox')

    delayed = []
    hold = { clinic: 37, paths: [preferencePath], gate: deferred() }
    await click('Preferences')
    await waitForDelayed(preferencePath)
    browser.setStep('clinic switch discards stale preference response')
    clinicId = 42
    await refreshSession()
    await wait(text('Clinic 42'))
    hold.gate.release()
    hold = undefined
    await delay(300)
    assert.equal(await evaluate(text('Low stock alerts')), false)
    assert.ok(
        browser.cancelledRequests.size > 0,
        'Clinic switch cancels stale preference reads',
    )
    await click('Notifications, 1 unread')
    await wait(rowCount(1))
    await click('Preferences')
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === true',
    )
    await evaluate(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').click()',
    )
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === false',
    )
    assert.deepEqual(preferenceWrites.at(-1), {
        clinic: 42,
        preference: {
            event: 'inventory.low_stock',
            channel: 'in_app',
            enabled: false,
        },
    })
    preferenceWriteStatus = 403
    await evaluate(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').click()',
    )
    await wait(
        text('Your permission to change notification preferences was revoked.'),
    )
    assert.equal(
        await evaluate(
            'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\').disabled',
        ),
        true,
    )
    preferenceWriteStatus = undefined
    await click('Check access')
    await wait(
        'document.querySelector(\'[aria-label="Low stock alerts in-app alerts"]\')?.checked === false',
    )
    await click('Inbox')
    clinicId = 37
    await refreshSession()
    await wait(text('Clinic 37'))
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 51 unread'`,
    )
    await evaluate(`${bell}.click()`)
    await wait(rowCount(50))

    await click('Next')
    await wait(text('Page 2 of 2'))
    await click('Mark read')
    await wait(text('50 unread'))
    await wait(rowCount(1))
    assert.deepEqual(writes[0], { path: `${inbox}/1/read`, clinic: 37 })
    await click('Mark all read')
    await wait(text('1 unread'))
    await wait(rowCount(2))
    assert.deepEqual(writes[1], { path: `${inbox}/read-all`, clinic: 37 })
    await click('Unread')
    await wait(rowCount(1))
    await click('Mark read')
    await wait(text('No unread notifications.'))
    await key('Escape', 27)
    await wait(focused('Notifications, 0 unread'))
    assert.equal(
        await evaluate("Boolean(document.querySelector('[role=dialog]'))"),
        false,
    )

    inboxStatus = 500
    countStatus = 500
    await click('Notifications, 0 unread')
    await wait(text('Could not load notifications.'))
    await wait(text('Could not load the unread count.'))
    inboxStatus = countStatus = undefined
    await click('Retry notifications')
    await wait(text('No unread notifications.'))
    await click('Close notifications')

    hold = {
        clinic: 37,
        paths: [inbox, `${inbox}/unread-count`],
        gate: deferred(),
    }
    browser.setStep('clinic switch with delayed inbox responses')
    await click('Notifications, 0 unread')
    await wait(text('Loading notifications'))
    await waitForDelayed(...hold.paths)
    clinicId = 42
    await refreshSession()
    await wait(text('Clinic 42'))
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 1 unread'`,
    )
    hold.gate.release()
    hold = undefined
    await click('Notifications, 1 unread')
    await wait(rowCount(1))
    await click('Open')
    await wait(text('Synthetic patient 42'))
    assert.equal(await evaluate(text('Synthetic patient 37')), false)
    await click('Back to notifications')
    assert.ok(
        browser.cancelledRequests.size > 0,
        'Old clinic requests are cancelled',
    )

    writeStatus = 403
    await click('Mark read')
    await wait(text('Changing notification read status is unavailable'))
    await wait(rowCount(1))
    assert.equal(await evaluate(text('Mark all read')), false)
    assert.equal(await evaluate(text('1 unread')), true)
    writeStatus = undefined

    delayed = []
    hold = { clinic: 42, paths: ['/api/appointments/20'], gate: deferred() }
    browser.setStep('grant revocation with delayed appointment response')
    await click('Open')
    await waitForDelayed(...hold.paths)
    permissions = ['staff_notifications.view', 'appointments.view']
    await refreshSession()
    await wait(`Boolean(${bell}) && !document.querySelector('[role=dialog]')`)
    hold.gate.release()
    hold = undefined
    await delay(300)
    assert.equal(await evaluate(text('Synthetic patient 42')), false)

    countStatus = 403
    permissions = ['staff_notifications.view', 'appointments.view']
    await refreshSession()
    const countsBefore = reads.length
    await evaluate(`${bell}.click()`)
    await wait(text('Notifications are unavailable for your account.'))
    assert.equal(await evaluate(text('1 unread')), false)
    assert.ok(
        reads
            .slice(countsBefore - 1)
            .some(request => request.path === `${inbox}/unread-count`),
    )

    inboxStatus = countStatus = undefined
    clinicId = 42
    records[42] = [
        {
            ...record(61, 501),
            type: 'message.received',
            target: { kind: 'conversation_thread', id: 501 },
        },
        {
            ...record(62, 701),
            type: 'task.assigned',
            target: { kind: 'task', id: 701 },
        },
    ]
    permissions = grants
    const writesBeforeTargets = writes.length
    await refreshSession()
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 2 unread'`,
    )
    await delay(350)
    await evaluate(`${bell}.click()`)
    await wait(
        "document.querySelector('[role=dialog]')?.getAttribute('aria-modal') === 'true'",
    )
    await wait(rowCount(2))

    delayed = []
    hold = {
        clinic: 42,
        paths: ['/api/conversation-threads/501'],
        gate: deferred(),
    }
    browser.setStep(
        'message target response discarded after permission revocation',
    )
    await click('Open')
    await waitForDelayed(...hold.paths)
    permissions = [
        'staff_notifications.view',
        'appointments.view',
        'dashboard.view',
        'tasks.view',
    ]
    await refreshSession()
    await wait(`Boolean(${bell}) && !document.querySelector('[role=dialog]')`)
    hold.gate.release()
    hold = undefined
    await delay(300)
    assert.equal(await evaluate(text('Internal thread clinic 42')), false)

    permissions = grants
    await refreshSession()
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 2 unread'`,
    )
    await delay(350)
    await evaluate(`${bell}.click()`)
    await wait(
        "document.querySelector('[role=dialog]')?.getAttribute('aria-modal') === 'true'",
    )
    await wait(rowCount(2))

    delayed = []
    hold = {
        clinic: 42,
        paths: ['/api/conversation-threads/501'],
        gate: deferred(),
    }
    browser.setStep('message target response discarded after clinic switch')
    await click('Open')
    await waitForDelayed(...hold.paths)
    clinicId = 37
    await refreshSession()
    await wait(text('Clinic 37'))
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 0 unread'`,
    )
    hold.gate.release()
    hold = undefined
    await delay(300)
    assert.equal(await evaluate(text('Internal thread clinic 42')), false)

    clinicId = 42
    await refreshSession()
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 2 unread'`,
    )
    await click('Notifications, 2 unread')
    await wait(rowCount(2))
    await click('Open')
    await wait(text('Internal conversation #501'))
    assert.equal(
        writes.length,
        writesBeforeTargets,
        'Opening a message target does not mark its notification read',
    )
    await click('Open conversation')
    await wait(
        "location.search.includes('tab=messages') && location.search.includes('thread=501')",
    )
    await wait(text('Internal thread clinic 42'))
    assert.equal(
        writes.length,
        writesBeforeTargets,
        'Navigating to a message keeps notification read state unchanged',
    )

    await click('Notifications, 2 unread')
    await wait(rowCount(2))
    await wait(
        "document.querySelector('[role=dialog] ul > li:nth-child(2) button')?.textContent.trim() === 'Open'",
    )
    await evaluate(
        "document.querySelector('[role=dialog] ul > li:nth-child(2) button').click()",
    )
    await wait(text('Authorized task clinic 42'))
    assert.equal(
        writes.length,
        writesBeforeTargets,
        'Opening a task target does not mark it read',
    )
    await click('Open tasks')
    await wait(
        "location.search.includes('tab=dashboard') && location.search.includes('task=701')",
    )
    await wait(text('Selected task'))
    await wait(text('Authorized task clinic 42'))
    assert.equal(
        writes.length,
        writesBeforeTargets,
        'Dashboard task recheck preserves notification read state',
    )

    taskStatus = 403
    await click('Notifications, 2 unread')
    await wait(rowCount(2))
    await wait(
        "document.querySelector('[role=dialog] ul > li:nth-child(2) button')?.textContent.trim() === 'Open'",
    )
    await evaluate(
        "document.querySelector('[role=dialog] ul > li:nth-child(2) button').click()",
    )
    await wait(text('This notification target is unavailable.'))
    assert.equal(await evaluate(text('Private task details')), false)
    taskStatus = undefined
    await click('Back to notifications')

    records[42].push(
        {
            ...record(71, 81),
            type: 'inventory.low_stock',
            target: {
                kind: 'inventory_item',
                id: 81,
                href: '/api/inventory/reports/low-stock?item_id=81',
            },
        },
        {
            ...record(72, 83),
            type: 'procurement.supplier_invoice_recorded',
            target: {
                kind: 'supplier_invoice',
                id: 83,
                href: '/api/procurement/supplier-invoices/83',
            },
        },
        {
            ...record(73, 84),
            type: 'insurance.claim_status_changed',
            target: {
                kind: 'insurance_claim',
                id: 84,
                href: '/api/patients/9/insurance-claims/84',
            },
        },
    )
    await refreshSession()
    await evaluate('window.dispatchEvent(new Event("focus"))')
    await wait(
        `${bell}?.getAttribute('aria-label') === 'Notifications, 5 unread'`,
    )
    await click('Notifications, 5 unread')
    await wait(rowCount(5))
    await evaluate(
        "document.querySelector('[role=dialog] li:nth-child(3) button').click()",
    )
    await wait(text('Low-stock inventory alert'))
    await wait(text('Open authorized workspace'))
    assert.deepEqual(operationalReads.at(-1), {
        path: '/api/inventory/reports/low-stock',
        clinic: 42,
    })
    await click('Back to notifications')
    await evaluate(
        "document.querySelector('[role=dialog] li:nth-child(4) button').click()",
    )
    await wait(text('Supplier invoice recorded'))
    await wait(text('It was not posted.'))
    assert.equal(await evaluate(text('It was paid.')), false)
    await click('Back to notifications')
    await evaluate(
        "document.querySelector('[role=dialog] li:nth-child(5) button').click()",
    )
    await wait(text('Insurance claim status changed'))
    await wait(text('does not confirm a payment'))
    assert.equal(await evaluate(text('Payment received')), false)
    operationalStatus = 403
    await click('Back to notifications')
    await evaluate(
        "document.querySelector('[role=dialog] li:nth-child(3) button').click()",
    )
    await wait(text('This notification target is unavailable.'))
    assert.equal(await evaluate(text('Private inventory record')), false)
    assert.equal(await evaluate(text('Open authorized workspace')), false)
    operationalStatus = undefined

    assert.deepEqual(browser.errors, [])
    console.log('Staff notifications browser checks passed')
})()
    .catch(error => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(async () => {
        hold?.gate.release()
        await browser?.close({ closeBrowser: false })
    })
