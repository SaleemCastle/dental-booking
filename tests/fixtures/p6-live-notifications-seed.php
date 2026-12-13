<?php

// Run through the isolated Laravel container after p5-integration-seed.php.
require '/var/www/html/vendor/autoload.php';
$app = require '/var/www/html/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Dentist;
use App\Models\Patient;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

if (DB::connection()->getDatabaseName() !== 'dental_booking_local') {
    throw new RuntimeException('Refusing to seed outside the disposable P6 QA database.');
}

$grants = [
    'alpha' => [
        'buyer' => [
            'staff_notifications.view', 'staff_notifications.mark_read',
            'appointments.view', 'dashboard.view', 'patients.view', 'tasks.view', 'messages.view',
            'messaging.internal.view', 'inventory_reports.view', 'suppliers.view',
            'insurance_claims.view', 'insurance_prior_authorizations.view',
        ],
        'writer' => [
            'staff_notifications.view', 'staff_notifications.mark_read',
            'appointments.view', 'appointments.create', 'patients.view',
            'tasks.view', 'tasks.create', 'messages.view', 'messaging.internal.view',
            'messaging.internal.send', 'messaging.internal.receive',
            'inventory.manage_catalog', 'inventory_reports.view', 'suppliers.view',
            'suppliers.manage', 'patient_insurance.view', 'patient_insurance.manage',
            'insurance_claims.view', 'insurance_claims.prepare',
            'insurance_prior_authorizations.view', 'insurance_prior_authorizations.manage',
        ],
        'insurance' => [
            'staff_notifications.view', 'staff_notifications.mark_read',
            'patients.view', 'patient_insurance.view', 'patient_insurance.manage',
            'insurance_claims.view', 'insurance_claims.prepare',
            'insurance_prior_authorizations.view', 'insurance_prior_authorizations.manage',
        ],
    ],
    'beta' => [
        'beta-writer' => [
            'staff_notifications.view', 'staff_notifications.mark_read',
            'suppliers.view', 'suppliers.manage', 'inventory_reports.view',
        ],
        'reporter' => ['staff_notifications.view', 'inventory_reports.view'],
    ],
];

$fixture = [];
foreach ($grants as $clinic => $roles) {
    $tenant = Tenant::where('slug', "p5-qa-$clinic")->firstOrFail();
    app(TenantContext::class)->run($tenant, function () use ($clinic, $tenant, $roles, &$fixture) {
        foreach ($roles as $name => $slugs) {
            $role = Role::where('slug', "p5-qa-$name")->firstOrFail();
            $found = Permission::whereIn('slug', $slugs)->pluck('slug')->all();
            $missing = array_values(array_diff($slugs, $found));
            if ($missing !== []) {
                throw new RuntimeException('Missing permission catalog entries: '.implode(', ', $missing));
            }
            $role->permissions()->syncWithoutDetaching(Permission::whereIn('slug', $slugs)->pluck('id'));
        }

        $patient = Patient::where('firstName', 'P5 Synthetic')->where('lastName', ucfirst($clinic))->firstOrFail();
        $dentist = Dentist::firstOrCreate(['email' => "p6-$clinic-dentist@example.test"], [
            'first_name' => 'P6 Synthetic', 'last_name' => ucfirst($clinic),
            'contact_number' => '000-000-0000', 'specialization' => 'General Dentistry',
        ]);
        $fixture[$clinic] = [
            'tenantId' => (int) $tenant->id,
            'patientId' => (int) $patient->id,
            'patientName' => trim($patient->firstName.' '.$patient->lastName),
            'dentistId' => (int) $dentist->id,
        ];
    });
}

$fixture['alpha']['buyerId'] = (int) User::where('email', 'p5-buyer@example.test')->value('id');
$fixture['alpha']['insuranceId'] = (int) User::where('email', 'p5-insurance@example.test')->value('id');
echo json_encode([
    'alphaTenantId' => $fixture['alpha']['tenantId'],
    'alphaPatientId' => $fixture['alpha']['patientId'],
    'alphaPatientName' => $fixture['alpha']['patientName'],
    'alphaDentistId' => $fixture['alpha']['dentistId'],
    'alphaBuyerId' => $fixture['alpha']['buyerId'],
    'alphaInsuranceId' => $fixture['alpha']['insuranceId'],
    'betaTenantId' => $fixture['beta']['tenantId'],
], JSON_THROW_ON_ERROR).PHP_EOL;
