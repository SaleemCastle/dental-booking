import { getInventoryPermissions } from '../../lib/permissions'
import {
    inventoryPath,
    InventoryDetail,
    InventoryRecord,
    InventoryView,
    StockPayload,
} from '../../services/inventory'
import type { Field, StockAction } from './StockForm'

export type StockAccess = ReturnType<typeof getInventoryPermissions>
const text = (
    name: string,
    label: string,
    maxLength: number,
    required = true,
): Field => ({ name, label, maxLength, required, nullable: !required })
const date = (name: string, label: string, required = true): Field => ({
    name,
    label,
    type: 'date',
    required,
    nullable: !required,
})
const reference = (
    name: string,
    label: string,
    view?: InventoryView,
    required = true,
): Field => ({
    name,
    label,
    type: 'number',
    reference: view,
    required,
    nullable: !required,
})
const decimal = (name: string, label: string, signed = false): Field => ({
    name,
    label,
    required: true,
    pattern: `${signed ? '-?' : ''}(0|[1-9][0-9]{0,11})([.][0-9]{1,6})?`,
})

const item = reference('item_id', 'Item ID', 'items')
const location = reference('location_id', 'Location ID', 'locations')
const lot = reference('lot_id', 'Lot ID (optional)', 'lots', false)
const supplier = reference(
    'supplier_id',
    'Supplier ID',
    'procurement/suppliers',
)
const reason = { ...text('reason', 'Reason', 500), type: 'textarea' } as const
const quantity = decimal('quantity', 'Quantity in item base unit')
const name = text('name', 'Name', 160)
const notes = {
    ...text('notes', 'Notes (optional)', 1000, false),
    type: 'textarea',
} as const
const contact = [
    name,
    {
        ...text('email', 'Email (optional)', 254, false),
        type: 'email',
    } as const,
    text('phone', 'Phone (optional)', 40, false),
]
const equipmentFields = [
    name,
    text('serial_number', 'Serial number (optional)', 120, false),
    text('location_label', 'Location label (optional)', 160, false),
]
const noZero = (quantity: string) => {
    if (!/[1-9]/.test(quantity)) throw new Error('Quantity must be nonzero.')
}
const positiveLines = (values: StockPayload) => {
    if (Array.isArray(values.lines))
        values.lines.forEach(line => noZero(String(line.quantity)))
    return values
}
const movementPayload = (values: StockPayload) => {
    const amount = String(values.quantity_delta)
    noZero(amount)
    if (values.kind !== 'adjustment' && amount.startsWith('-')) {
        throw new Error('Enter a positive quantity for receipts and issues.')
    }
    return {
        ...values,
        quantity_delta: values.kind === 'issue' ? '-' + amount : amount,
    }
}

const movement: StockAction = {
    title: 'Record stock movement',
    path: '/api/inventory/movements',
    fields: [
        item,
        location,
        lot,
        {
            name: 'kind',
            label: 'Movement type',
            required: true,
            options: {
                receipt: 'Receipt',
                issue: 'Issue',
                adjustment: 'Adjustment',
            },
        },
        decimal('quantity_delta', 'Quantity in item base unit', true),
        reason,
    ],
    note:
        'Enter a positive quantity for receipts and issues. Adjustments can increase or decrease stock.',
    conflictHint:
        'Check the available quantity and lot expiry before recording this movement.',
    idempotent: true,
    prepare: movementPayload,
}

export const correction = (id?: number): StockAction => ({
    title: id ? `Correct movement #${id}` : 'Correct a movement',
    path: values =>
        `/api/inventory/movements/${id ?? values.movement_id}/corrections`,
    fields: id
        ? [reason]
        : [reference('movement_id', 'Original movement ID'), reason],
    prepare: values => ({ reason: values.reason }),
    note: 'A correction appends a reversing entry to movement history.',
    conflictHint:
        'Check whether the original has already been corrected and whether reversing it would leave enough stock.',
    idempotent: true,
})

export const equipmentHistoryAction = (
    kind: 'maintenance' | 'warranties',
    id?: number,
): StockAction => ({
    title: kind === 'maintenance' ? 'Record maintenance' : 'Record warranty',
    path: values => `/api/equipment/${id ?? values.equipment_id}/${kind}`,
    fields: [
        ...(id ? [] : [reference('equipment_id', 'Equipment ID', 'equipment')]),
        ...(kind === 'maintenance'
            ? [
                  date('performed_on', 'Performed on'),
                  date('next_due_on', 'Next due (optional)', false),
              ]
            : [date('starts_on', 'Starts on'), date('ends_on', 'Ends on')]),
        text('provider', 'Provider', 160, kind === 'warranties'),
        text('reference', 'Reference (optional)', 120, false),
        {
            ...text('details', 'Details', 1000, kind === 'maintenance'),
            type: 'textarea',
        },
    ],
    prepare: ({ equipment_id, ...payload }) => payload,
    idempotent: true,
})

export const createActions = (
    view: InventoryView,
    access: StockAccess,
): StockAction[] => {
    const path = inventoryPath(view)
    switch (view) {
        case 'items':
            return access.manageCatalog
                ? [
                      {
                          title: 'Add item',
                          path,
                          fields: [
                              text('sku', 'SKU', 64),
                              name,
                              text('base_unit', 'Base unit', 32),
                          ],
                          note:
                              'Use an uppercase SKU and a lowercase base unit, such as box.',
                      },
                  ]
                : []
        case 'locations':
            return access.manageCatalog
                ? [
                      {
                          title: 'Add location',
                          path,
                          fields: [text('code', 'Location code', 64), name],
                      },
                  ]
                : []
        case 'lots':
            return access.manageCatalog
                ? [
                      {
                          title: 'Add lot',
                          path,
                          fields: [
                              item,
                              text('code', 'Lot code', 64),
                              date(
                                  'expires_on',
                                  'Expiry date (optional)',
                                  false,
                              ),
                          ],
                      },
                  ]
                : []
        case 'movements':
            return [
                ...(access.recordMovements ? [movement] : []),
                ...(access.correctMovements && !access.view
                    ? [correction()]
                    : []),
            ]
        case 'procurement/suppliers':
            return access.suppliersManage
                ? [
                      {
                          title: 'Add supplier',
                          path,
                          fields: [
                              text('code', 'Supplier code', 64),
                              ...contact,
                          ],
                      },
                  ]
                : []
        case 'procurement/purchase-orders':
            return access.ordersManage
                ? [
                      {
                          title: 'Create purchase order draft',
                          path,
                          fields: [supplier, notes],
                          lineFields: [item, quantity],
                          prepare: positiveLines,
                          idempotent: true,
                      },
                  ]
                : []
        case 'procurement/supplier-receipts':
            return access.receiptsRecord
                ? [
                      {
                          title: 'Record supplier receipt',
                          path,
                          fields: [
                              supplier,
                              text('reference', 'Delivery reference', 80),
                              date('received_on', 'Received on'),
                          ],
                          lineFields: [item, location, lot, quantity],
                          prepare: positiveLines,
                          idempotent: true,
                          note:
                              'Recording a direct delivery adds physical stock to each item, location and lot.',
                      },
                  ]
                : []
        case 'procurement/supplier-invoices':
            return access.invoicesRecord
                ? [
                      {
                          title: 'Record supplier invoice',
                          path,
                          fields: [
                              supplier,
                              reference(
                                  'supplier_receipt_id',
                                  'Supplier receipt ID (optional)',
                                  'procurement/supplier-receipts',
                                  false,
                              ),
                              text('invoice_number', 'Invoice number', 80),
                              date('invoice_date', 'Invoice date'),
                              date(
                                  'due_on',
                                  'Reported due date (optional)',
                                  false,
                              ),
                              {
                                  ...text('currency', 'Currency', 3),
                                  pattern: '[A-Z]{3}',
                              },
                              {
                                  name: 'reported_total',
                                  label: 'Reported total',
                                  required: true,
                                  pattern:
                                      '(0|[1-9][0-9]{0,15})([.][0-9]{1,2})?',
                              },
                          ],
                          idempotent: true,
                          note:
                              'This register records supplier invoice observations. It does not post to accounting.',
                      },
                  ]
                : []
        case 'equipment':
            return [
                ...(access.equipmentManage
                    ? [
                          {
                              title: 'Register equipment',
                              path,
                              fields: [
                                  text('asset_tag', 'Asset tag', 64),
                                  ...equipmentFields,
                              ],
                          },
                      ]
                    : []),
                ...(access.equipmentHistory && !access.equipmentView
                    ? [
                          equipmentHistoryAction('maintenance'),
                          equipmentHistoryAction('warranties'),
                      ]
                    : []),
            ]
        default:
            return []
    }
}

export const editSupplier = (
    row: InventoryRecord & { id: number },
): StockAction => ({
    title: `Edit supplier #${row.id}`,
    path: `/api/procurement/suppliers/${row.id}`,
    method: 'patch',
    fields: [
        ...contact,
        {
            name: 'active',
            label: 'Supplier status',
            required: true,
            boolean: true,
            options: { true: 'Active', false: 'Inactive' },
        },
    ],
    values: row,
})

export const editDraft = (order: InventoryDetail): StockAction => ({
    title: 'Replace purchase order draft',
    conflictHint:
        'Reload the draft to see its current version before applying your edits.',
    path: `/api/procurement/purchase-orders/${order.id}`,
    method: 'put',
    fields: [notes],
    values: { notes: typeof order.notes === 'string' ? order.notes : null },
    lineFields: [item, quantity],
    lines: order.lines,
    prepare: values => ({
        ...positiveLines(values),
        version: Number(order.version),
    }),
})

export const editEquipment = (asset: InventoryDetail): StockAction => ({
    title: 'Update equipment',
    conflictHint: 'Reload the asset to check its current version and status.',
    path: `/api/equipment/${asset.id}`,
    method: 'patch',
    fields: [
        ...equipmentFields,
        {
            name: 'status',
            label: 'Status',
            required: true,
            options:
                asset.status === 'retired'
                    ? { retired: 'Retired' }
                    : {
                          active: 'Active',
                          out_of_service: 'Out of service',
                          retired: 'Retired',
                      },
        },
    ],
    values: {
        name: String(asset.name),
        serial_number:
            typeof asset.serial_number === 'string'
                ? asset.serial_number
                : null,
        location_label:
            typeof asset.location_label === 'string'
                ? asset.location_label
                : null,
        status: String(asset.status),
    },
    prepare: values => ({ ...values, version: Number(asset.version) }),
})
