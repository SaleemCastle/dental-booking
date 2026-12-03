<?php

// Run through the isolated Laravel container with this file on stdin.
require '/var/www/html/vendor/autoload.php';
$app = require '/var/www/html/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Patient;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\User;
use App\Services\InventoryWorkflow;
use App\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$password = getenv('P5_QA_PASSWORD');
if (DB::connection()->getDatabaseName() !== 'dental_p5_integration_qa' || strlen($password ?: '') < 16) {
    throw new RuntimeException('Use the disposable P5 database and supply a synthetic password.');
}

$domains = [
    'inventory' => ['view', 'manage_catalog', 'record_movements', 'correct_movements'],
    'inventory_reports' => ['view'],
    'suppliers' => ['view', 'manage'],
    'purchase_orders' => ['view', 'manage'],
    'supplier_receipts' => ['view', 'record'],
    'supplier_invoices' => ['view', 'record'],
    'equipment' => ['view', 'manage', 'record_history'],
    'insurance_catalog' => ['view', 'manage'],
    'patient_insurance' => ['view', 'manage'],
    'insurance_reports' => ['view'],
    'patients' => ['view'],
];
$writerGrants = [];
foreach ($domains as $domain => $actions) {
    foreach ($actions as $action) {
        $writerGrants[] = "$domain.$action";
    }
}

$fixtures = [
    'alpha' => [
        'writer' => $writerGrants,
        'buyer' => ['inventory.view', 'suppliers.view', 'suppliers.manage', 'purchase_orders.view',
            'purchase_orders.manage', 'supplier_receipts.view', 'supplier_receipts.record',
            'supplier_invoices.view', 'supplier_invoices.record'],
        'assets' => ['equipment.view', 'equipment.manage', 'equipment.record_history', 'inventory_reports.view'],
        'insurance' => ['insurance_catalog.view', 'insurance_catalog.manage',
            'patient_insurance.view', 'patient_insurance.manage', 'insurance_reports.view', 'patients.view'],
        'viewer' => ['inventory.view', 'suppliers.view', 'purchase_orders.view',
            'supplier_receipts.view', 'supplier_invoices.view', 'equipment.view',
            'patients.view', 'patient_insurance.view'],
    ],
    'beta' => [
        'beta-writer' => $writerGrants,
        'reporter' => ['inventory_reports.view'],
        'denied' => ['dashboard.view', 'patients.view'],
    ],
];
$tenants = [];
$patients = [];
foreach ($fixtures as $name => $users) {
    $tenant = Tenant::updateOrCreate(['slug' => "p5-qa-$name"], ['name' => 'P5 QA '.ucfirst($name), 'active' => true]);
    $tenants[$name] = $tenant->id;
    app(TenantContext::class)->run($tenant, function () use ($users, $password, $tenant, $name, &$patients) {
        foreach ($users as $key => $grants) {
            $role = Role::updateOrCreate(['slug' => "p5-qa-$key"], ['name' => "P5 QA $key"]);
            $ids = Permission::whereIn('slug', $grants)->pluck('id');
            if ($ids->count() !== count($grants)) {
                throw new RuntimeException('Missing permission catalog entries.');
            }
            $role->permissions()->sync($ids);
            $user = User::updateOrCreate(['email' => "p5-$key@example.test"], [
                'name' => "P5 QA $key",
                'password' => Hash::make($password),
            ]);
            $user->forceFill(['email_verified_at' => now()])->save();
            $user->tenants()->sync([$tenant->id]);
            $user->roles()->sync([$role->id]);
            if ($key === 'beta-writer' && !DB::table('inventory_items')->where('tenant_id', $tenant->id)->where('sku', 'P5-BETA-SEED')->exists()) {
                app(InventoryWorkflow::class)->createDefinition('items', [
                    'sku' => 'P5-BETA-SEED', 'name' => 'Beta sentinel stock', 'base_unit' => 'box',
                ], $user);
            }
        }
        $patient = Patient::firstOrCreate(['firstName' => 'P5 Synthetic', 'lastName' => ucfirst($name)], [
            'appointments' => 'QA', 'sex' => 'Other', 'streetAddress' => '1 Fixture Street',
            'town' => 'Fixture Town', 'city' => 'Fixture City', 'notes' => 'Synthetic fixture',
            'emergency_contact_name' => 'Fixture Contact', 'emergency_contact_phone' => '000-000-0000',
            'emergency_contact_relationship' => 'Other', 'allergies' => [], 'medications' => [],
            'medical_alerts' => [],
        ]);
        $patients[$name] = $patient->id;
    });
}

echo json_encode(['tenants' => $tenants, 'patients' => $patients], JSON_THROW_ON_ERROR).PHP_EOL;
