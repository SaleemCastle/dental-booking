<?php

// Run only inside the disposable Laravel/PostgreSQL integration container.
require '/var/www/html/vendor/autoload.php';
$app = require '/var/www/html/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Permission;
use App\Models\Role;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;

if (DB::connection()->getDatabaseName() !== 'dental_p5_integration_qa') {
    throw new RuntimeException('Refusing to seed a non-QA database.');
}

$roleGrants = [
    'alpha' => [
        'p5-qa-buyer' => ['staff_notifications.view', 'staff_notifications.mark_read'],
        'p5-qa-writer' => ['staff_notifications.view', 'staff_notifications.mark_read'],
        'p5-qa-assets' => ['staff_notifications.view', 'staff_notifications.mark_read'],
        'p5-qa-insurance' => [
            'staff_notifications.view', 'staff_notifications.mark_read',
            'insurance_claims.view', 'insurance_prior_authorizations.view',
        ],
    ],
    'beta' => [
        'p5-qa-beta-writer' => ['staff_notifications.view', 'staff_notifications.mark_read'],
        'p5-qa-reporter' => ['staff_notifications.view', 'staff_notifications.mark_read'],
    ],
];

foreach ($roleGrants as $clinic => $roles) {
    $tenant = Tenant::where('slug', "p5-qa-{$clinic}")->firstOrFail();
    app(App\Tenancy\TenantContext::class)->run($tenant, function () use ($roles) {
        foreach ($roles as $slug => $slugs) {
            $role = Role::where('slug', $slug)->firstOrFail();
            $ids = Permission::whereIn('slug', $slugs)->pluck('id');
            if ($ids->count() !== count(array_unique($slugs))) {
                throw new RuntimeException("Missing notification permission catalog for {$slug}.");
            }
            $role->permissions()->syncWithoutDetaching($ids);
        }
    });
}

echo "M4 QA permissions seeded for alpha and beta clinics.\n";
