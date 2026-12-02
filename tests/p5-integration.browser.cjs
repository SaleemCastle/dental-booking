const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { openBrowser } = require('./browser-session.cjs')

const origin = 'http://localhost:3033'
const backend = 'http://localhost:10001'
const password = process.env.P5_QA_PASSWORD
assert.ok(password, 'Set P5_QA_PASSWORD to match the disposable fixture seed.')
const prefix = `QA${Date.now()}`
const today = new Date().toISOString().slice(0, 10)
const quote = JSON.stringify

async function run() {
    let delayedPlanPath
    let delayedPlanRequests = 0
    const browser = await openBrowser({
        origin,
        apiOrigin: backend,
        delayRequest: url => {
            if (url.pathname !== delayedPlanPath) return 0
            delayedPlanRequests++
            return 800
        },
    })
    let tenant
    let loggedIn = false
    const bodyHas = value =>
        browser.wait(
            `document.querySelector('main')?.innerText.includes(${quote(
                value,
            )})`,
        )
    const api = (
        path,
        { method = 'GET', data, key, clinic = tenant, csrf = true } = {},
    ) =>
        browser.evaluate(`(async () => {
            const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
            const xsrf = document.cookie.split('; ').find(pair => pair.startsWith('XSRF-TOKEN='))
            if (${csrf} && xsrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrf.slice(11))
            if (${quote(clinic) ?? 'null'}) headers['X-Tenant-Id'] = ${
            quote(clinic) ?? 'null'
        }
            if (${quote(key) ?? 'null'}) headers['Idempotency-Key'] = ${
            quote(key) ?? 'null'
        }
            const body = ${quote(data) ?? 'undefined'}
            if (body !== undefined) headers['Content-Type'] = 'application/json'
            const response = await fetch(${quote(backend + path)}, {
                method: ${quote(
                    method,
                )}, headers, credentials: 'include', body: JSON.stringify(body),
            })
            return { status: response.status, tenant: response.headers.get('X-Tenant-Id'),
                payload: (response.headers.get('content-type') ?? '').includes('json') ? await response.json() : null }
        })()`)
    const read = async path => {
        const result = await api(path)
        assert.equal(result.status, 200, path)
        assert.equal(result.tenant, String(tenant), path)
        return result.payload
    }
    const find = async (path, field, value) => {
        const { data } = await read(`${path}?per_page=100`)
        const row = data.find(item => item[field] === value)
        assert.ok(row, `${path} contains ${field}=${value}`)
        return row
    }
    const login = async role => {
        if (loggedIn)
            assert.equal((await api('/logout', { method: 'POST' })).status, 200)
        tenant = null
        assert.equal((await api('/sanctum/csrf-cookie')).status, 200)
        assert.equal(
            (
                await api('/login', {
                    method: 'POST',
                    data: { email: `p5-${role}@example.test`, password },
                })
            ).status,
            200,
        )
        loggedIn = true
        const user = await api('/api/user')
        assert.equal(user.status, 200)
        tenant = user.payload.data.current_tenant_id
        return tenant
    }
    const navigate = url => browser.send('Page.navigate', { url: origin + url })
    const view = title => browser.click(title)
    const hasView = title =>
        browser.evaluate(
            `Array.from(document.querySelectorAll('[aria-label="Stock views"] button')).some(button => button.textContent.trim() === ${quote(
                title,
            )})`,
        )
    const formSelector = title =>
        `Array.from(document.querySelectorAll('summary')).find(summary => summary.textContent.trim() === ${quote(
            title,
        )})`
    const submit = async (title, values, expectSaved = true) => {
        const summary = formSelector(title)
        const form = `${summary}?.parentElement.querySelector('form')`
        await browser.wait(summary)
        await browser.evaluate(
            `(() => { const summary = ${summary}; if (!summary.parentElement.open) summary.click() })()`,
        )
        await browser.wait(form)
        const invalid = await browser.evaluate(`(() => {
            const form = ${form}
            for (const [name, value] of Object.entries(${quote(values)})) {
                if (!form.elements.namedItem(name)) return 'Missing input ' + name
                form.elements.namedItem(name).value = value
            }
            if (!form.checkValidity()) return Array.from(form.elements).filter(el => el.validity && !el.validity.valid).map(el => el.name).join(', ')
            form.requestSubmit()
            return ''
        })()`)
        assert.equal(invalid, '', title)
        if (expectSaved)
            await browser.wait(`${form}?.innerText.includes('Saved.')`)
    }
    const selectRow = id => browser.click(`Open #${id}`)
    const catalog = '/api/inventory'
    const procurement = '/api/procurement'

    try {
        await navigate('/login')
        await browser.wait('document.readyState === "complete"')
        const alpha = await login('writer')
        await navigate('/?tab=stock')
        await bodyHas('Stock')

        await view('Items')
        await submit('Add item', {
            sku: prefix,
            name: 'Synthetic gauze',
            base_unit: 'box',
        })
        await bodyHas(prefix)
        const item = await find(catalog + '/items', 'sku', prefix)
        await view('Locations')
        await submit('Add location', {
            code: prefix,
            name: 'Synthetic stockroom',
        })
        const location = await find(catalog + '/locations', 'code', prefix)
        await view('Lots')
        await submit('Add lot', {
            item_id: item.id,
            code: prefix,
            expires_on: '2000-01-01',
        })
        const lot = await find(catalog + '/lots', 'code', prefix)
        await view('Movements')
        const movement = { item_id: item.id, location_id: location.id }
        await submit('Record stock movement', {
            ...movement,
            kind: 'receipt',
            quantity_delta: '3.125001',
            reason: prefix,
        })
        const original = await find(catalog + '/movements', 'reason', prefix)
        assert.equal(original.quantity_delta, '3.125001')
        await submit('Record stock movement', {
            ...movement,
            kind: 'issue',
            quantity_delta: '0.125001',
            reason: prefix + '-issue',
        })
        const issue = await find(
            catalog + '/movements',
            'reason',
            prefix + '-issue',
        )
        assert.equal(issue.quantity_delta, '-0.125001')
        await browser.click(`Correct #${issue.id}`)
        await submit(`Correct movement #${issue.id}`, {
            reason: prefix + '-correction',
        })
        const correction = await find(
            catalog + '/movements',
            'reason',
            prefix + '-correction',
        )
        assert.equal(correction.corrects_movement_id, issue.id)
        assert.equal(correction.quantity_delta, '0.125001')

        const postMovement = (
            kind,
            quantity_delta,
            lotId,
            key = randomUUID(),
            csrf = true,
        ) =>
            api(catalog + '/movements', {
                method: 'POST',
                key,
                csrf,
                data: {
                    ...movement,
                    kind,
                    quantity_delta,
                    lot_id: lotId,
                    reason: prefix + '-contract',
                },
            })
        assert.equal(
            (await postMovement('receipt', '1', lot.id, randomUUID(), false))
                .status,
            419,
        )
        assert.equal((await postMovement('issue', '-50', null)).status, 409)
        const key = randomUUID()
        const created = await postMovement('receipt', '1', lot.id, key)
        assert.equal(created.status, 201)
        const replay = await postMovement('receipt', '1', lot.id, key)
        assert.equal(replay.status, 200)
        assert.equal(replay.payload.data.replayed, true)
        assert.equal(
            replay.payload.data.movement.id,
            created.payload.data.movement.id,
        )
        assert.equal((await postMovement('issue', '-1', lot.id)).status, 409)
        const page = await read(
            catalog + '/balances?page=1&per_page=1&item_id=' + item.id,
        )
        assert.ok(page.meta.pagination.lastPage >= 2)
        await submit(
            'Record stock movement',
            {
                ...movement,
                kind: 'issue',
                lot_id: lot.id,
                quantity_delta: '1',
                reason: prefix + '-expired',
            },
            false,
        )
        await bodyHas('Check the available quantity and lot expiry')

        assert.equal(await login('buyer'), alpha)
        await navigate('/?tab=stock')
        await view('Suppliers')
        await submit('Add supplier', { code: prefix, name: 'Synthetic vendor' })
        const supplier = await find(procurement + '/suppliers', 'code', prefix)
        await browser.click(`Edit #${supplier.id}`)
        await submit(
            `Edit supplier #${supplier.id}`,
            { phone: '000-0000' },
            false,
        )
        await bodyHas('000-0000')
        assert.equal(
            (await find(procurement + '/suppliers', 'code', prefix)).phone,
            '000-0000',
        )

        await view('Purchase order drafts')
        await submit('Create purchase order draft', {
            supplier_id: supplier.id,
            notes: prefix,
            'line-0-item_id': item.id,
            'line-0-quantity': '2.005',
        })
        const order = await find(
            procurement + '/purchase-orders',
            'supplier_id',
            supplier.id,
        )
        await selectRow(order.id)
        await bodyHas('Recorded lines')
        await submit(
            'Replace purchase order draft',
            { 'line-0-quantity': '3.000001' },
            false,
        )
        await bodyHas('3.000001')
        const orderDetail = (
            await read(procurement + '/purchase-orders/' + order.id)
        ).data
        assert.equal(orderDetail.lines[0].quantity, '3.000001')
        assert.equal(orderDetail.version, order.version + 1)

        await view('Supplier receipts')
        await submit('Record supplier receipt', {
            supplier_id: supplier.id,
            reference: prefix,
            received_on: today,
            'line-0-item_id': item.id,
            'line-0-location_id': location.id,
            'line-0-lot_id': lot.id,
            'line-0-quantity': '2.500001',
        })
        const receipt = await find(
            procurement + '/supplier-receipts',
            'reference',
            prefix,
        )
        await selectRow(receipt.id)
        await bodyHas('2.500001')
        const receiptDetail = (
            await read(procurement + '/supplier-receipts/' + receipt.id)
        ).data
        assert.equal(receiptDetail.lines[0].quantity, '2.500001')
        assert.equal(receiptDetail.lines[0].lot_code, prefix)

        await view('Supplier invoice register')
        await bodyHas('Nonposting')
        await submit('Record supplier invoice', {
            supplier_id: supplier.id,
            supplier_receipt_id: receipt.id,
            invoice_number: prefix,
            invoice_date: today,
            currency: 'USD',
            reported_total: '123.45',
        })
        const invoice = await find(
            procurement + '/supplier-invoices',
            'invoice_number',
            prefix,
        )
        await selectRow(invoice.id)
        await bodyHas('Linked supplier receipt')
        const invoiceDetail = (
            await read(procurement + '/supplier-invoices/' + invoice.id)
        ).data
        assert.equal(invoiceDetail.reported_total, '123.45')
        assert.equal(invoiceDetail.supplier_receipt_id, receipt.id)

        assert.equal(await login('assets'), alpha)
        await navigate('/?tab=stock')
        await view('Equipment')
        await submit('Register equipment', {
            asset_tag: prefix,
            name: 'Synthetic sterilizer',
        })
        const equipment = await find('/api/equipment', 'asset_tag', prefix)
        await selectRow(equipment.id)
        await submit('Update equipment', { status: 'out_of_service' }, false)
        await bodyHas('out of service')
        assert.equal(
            (await read('/api/equipment/' + equipment.id)).data.version,
            equipment.version + 1,
        )
        await submit('Record maintenance', {
            performed_on: today,
            details: prefix + '-maintenance',
        })
        await bodyHas(prefix + '-maintenance')
        await submit('Record warranty', {
            starts_on: today,
            ends_on: today,
            provider: prefix + '-provider',
        })
        await bodyHas(prefix + '-provider')
        assert.equal(
            (await read(`/api/equipment/${equipment.id}/maintenance`)).data[0]
                .details,
            prefix + '-maintenance',
        )
        assert.equal(
            (await read(`/api/equipment/${equipment.id}/warranties`)).data[0]
                .provider,
            prefix + '-provider',
        )

        await view('Low stock')
        await browser.evaluate(
            "document.querySelector('[name=threshold]').value = '10.000001'",
        )
        await browser.click('Run report')
        await bodyHas('10.000001')
        await view('Lot expiry')
        await browser.click('Run report')
        await bodyHas('expired')
        const lowStock = await read(
            catalog +
                '/reports/low-stock?threshold=3.125001&location_id=' +
                location.id,
        )
        assert.equal(lowStock.meta.criteria.threshold, '3.125001')
        assert.equal(
            lowStock.data.find(row => row.item_id === item.id).usable_quantity,
            '3.125001',
        )
        const expiry = await read(
            catalog + '/reports/expiry?days=0&location_id=' + location.id,
        )
        assert.equal(expiry.meta.criteria.days, 0)
        assert.equal(
            expiry.data.find(row => row.lot_id === lot.id).physical_quantity,
            '3.500001',
        )

        const uiWrites = browser.requests.filter(
            request =>
                request.method === 'POST' &&
                request.url === backend + catalog + '/movements' &&
                request.postData?.includes('3.125001'),
        )
        assert.equal(uiWrites.length, 1)
        const headers = Object.fromEntries(
            Object.entries(uiWrites[0].headers).map(([k, v]) => [
                k.toLowerCase(),
                v,
            ]),
        )
        assert.equal(String(headers['x-tenant-id']), String(alpha))
        assert.ok(headers['x-xsrf-token'])
        assert.match(headers['idempotency-key'], /^[0-9a-f-]{36}$/i)

        assert.equal(await login('insurance'), alpha)
        const insurerIds = []
        for (const label of ['First', 'Second']) {
            const createdInsurer = await api('/api/insurance/insurers', {
                method: 'POST',
                data: {
                    code: prefix + label.toUpperCase(),
                    name: `${label} synthetic insurer ${prefix}`,
                },
            })
            assert.equal(createdInsurer.status, 201)
            const insurer = createdInsurer.payload.data.insurer
            insurerIds.push(insurer.id)
            const createdPlan = await api(
                `/api/insurance/insurers/${insurer.id}/plans`,
                {
                    method: 'POST',
                    data: {
                        code: prefix,
                        name: `${label} synthetic plan ${prefix}`,
                    },
                },
            )
            assert.equal(createdPlan.status, 201)
        }
        const patientOfClinic = async () =>
            (await read('/api/patients')).data.patients[0].id
        const patientAlpha = await patientOfClinic()
        const coverage = `Synthetic coverage ${prefix}`
        const associationPath = id =>
            `/api/patients/${id}/insurance-associations`
        assert.equal(
            (
                await api(associationPath(patientAlpha), {
                    method: 'POST',
                    data: { unverified_insurer_name: coverage },
                })
            ).status,
            201,
        )
        delayedPlanPath = `/api/insurance/insurers/${insurerIds[0]}/plans`
        await navigate('/?tab=insurance')
        await bodyHas('Insurance catalog')
        await bodyHas('Open patient list')
        const insurerSelect =
            "Array.from(document.querySelectorAll('main select')).find(select => select.parentElement.firstChild.textContent === 'Insurer')"
        const selectInsurer = id =>
            browser.evaluate(`(() => {
            const select = ${insurerSelect}
            select.value = ${quote(String(id))}
            select.dispatchEvent(new Event('change', { bubbles: true }))
        })()`)
        await browser.wait(
            `${insurerSelect}?.querySelector('option[value="${insurerIds[0]}"]')`,
        )
        await selectInsurer(insurerIds[0])
        await selectInsurer(insurerIds[1])
        await bodyHas(`Second synthetic plan ${prefix}`)
        await browser.delay(950)
        assert.ok(delayedPlanRequests > 0, 'First insurer request was delayed.')
        assert.equal(
            await browser.evaluate(
                `document.querySelector('main').innerText.includes(${quote(
                    `First synthetic plan ${prefix}`,
                )})`,
            ),
            false,
        )
        assert.equal(
            await browser.evaluate(
                `document.querySelector('main').innerText.includes(${quote(
                    coverage,
                )})`,
            ),
            false,
        )
        assert.equal(
            (
                await read(
                    `/api/reports/insurance?date_from=${today}&date_to=${today}`,
                )
            ).statusCode,
            200,
        )
        await browser.evaluate(
            "Array.from(document.querySelectorAll('main a')).find(link => link.textContent.trim() === 'Open patient list').click()",
        )
        await browser.click('View patient P5 Synthetic Alpha')
        await browser.click('Insurance')
        await bodyHas(coverage)

        assert.equal(await login('viewer'), alpha)
        await navigate('/?tab=stock')
        await view('Items')
        await bodyHas(prefix)
        assert.equal(await hasView('Low stock'), false)
        assert.equal(
            await browser.evaluate(formSelector('Add item')),
            undefined,
        )
        assert.equal(
            (await api(catalog + '/items', { method: 'POST', data: {} }))
                .status,
            403,
        )
        assert.equal((await api(catalog + '/reports/low-stock')).status, 403)
        assert.equal(
            (
                await api(
                    `/api/reports/insurance?date_from=${today}&date_to=${today}`,
                )
            ).status,
            403,
        )
        assert.equal((await api('/api/insurance/insurers')).status, 403)
        assert.ok(
            (await read(associationPath(patientAlpha))).data.some(
                row => row.unverified_insurer_name === coverage,
            ),
        )

        const beta = await login('reporter')
        assert.notEqual(alpha, beta)
        await navigate('/?tab=stock')
        await view('Low stock')
        assert.equal(await hasView('Items'), false)
        await browser.click('Run report')
        await bodyHas('Beta sentinel stock')
        assert.equal(
            await browser.evaluate(
                `document.querySelector('main').innerText.includes(${quote(
                    prefix,
                )})`,
            ),
            false,
        )
        assert.equal((await api(catalog + '/items')).status, 403)
        assert.equal(
            (await api(catalog + '/reports/low-stock', { clinic: alpha }))
                .status,
            403,
        )
        assert.equal(
            (await api(catalog + '/reports/expiry?location_id=' + location.id))
                .status,
            404,
        )

        assert.equal(await login('denied'), beta)
        const patientBeta = await patientOfClinic()
        assert.notEqual(patientAlpha, patientBeta)
        assert.equal((await api(associationPath(patientBeta))).status, 403)
        assert.equal((await api(associationPath(patientAlpha))).status, 404)
        await navigate('/?tab=stock')
        await browser.wait(
            'new URL(location.href).searchParams.get("tab") === "dashboard"',
        )
        assert.equal(await hasView('Low stock'), false)
        assert.equal((await api(catalog + '/balances')).status, 403)
        assert.equal((await api(catalog + '/reports/low-stock')).status, 403)
        assert.deepEqual(browser.errors, [])
        console.log(
            'P5 live Chromium/Laravel/PostgreSQL integration passed for all scoped P5 endpoints and two synthetic clinics.',
        )
    } finally {
        await browser.close()
    }
}

run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
