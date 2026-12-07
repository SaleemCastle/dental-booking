import React, { useState } from 'react'
import Image from 'next/image'
import {
    FiChevronDown,
    FiChevronLeft,
    FiChevronRight,
    FiLogOut,
} from 'react-icons/fi'
import { AppModule, getStaffNotificationPermissions } from '../lib/permissions'
import {
    AuthUser,
    CurrentClinic,
    getAuthRoleLabel,
    getAuthUserDisplayName,
    getAuthUserEmail,
} from '../lib/auth-session'
import { formatModuleLabel } from '../utils'
import ActionButton from './ActionButton'
import Searchbar from './Searchbar'
import UserAvatar from './UserAvatar'
import StaffNotificationCenter from './StaffNotificationCenter'
import { getUserAvatarUrl } from '../lib/user-avatar'

const WorkspaceHeader = ({
    currentTab,
    user,
    currentTenant,
    patientSearch = '',
    onPatientSearchChange,
    onPatientSearchClear,
    onAddPatient,
    onToggleSidebar,
    isSidebarCollapsed,
    onLogout,
    isLoggingOut = false,
}: {
    currentTab: AppModule
    user: AuthUser | null
    currentTenant: CurrentClinic | null
    patientSearch?: string
    onPatientSearchChange: (value: string) => void
    onPatientSearchClear: () => void
    onAddPatient: () => void
    onToggleSidebar: () => void
    isSidebarCollapsed: boolean
    onLogout: () => void
    isLoggingOut?: boolean
}) => {
    const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
    const displayName = getAuthUserDisplayName(user)
    const displayEmail = getAuthUserEmail(user)
    const notifications = getStaffNotificationPermissions(user)

    return (
        <header className="relative z-20 flex h-16 items-center border-b border-clinic-line bg-white px-4 sm:px-6">
            <div
                className={`relative flex h-full shrink-0 items-center border-r border-clinic-line transition-[width] duration-300 ease-in-out ${
                    isSidebarCollapsed
                        ? 'w-[48px] justify-center md:justify-start'
                        : 'w-[196px] gap-2 pr-4'
                }`}>
                <Image
                    src="/logo/pure_pearl.svg"
                    alt=""
                    width={26}
                    height={26}
                    className="shrink-0 object-contain"
                />
                <span
                    className={`overflow-hidden whitespace-nowrap text-sm font-extrabold text-clinic-ink transition-[max-width,opacity] duration-300 ${
                        isSidebarCollapsed
                            ? 'max-w-0 opacity-0'
                            : 'max-w-36 opacity-100'
                    }`}>
                    Pure Pearl
                </span>
                <button
                    type="button"
                    aria-label={
                        isSidebarCollapsed
                            ? 'Expand navigation sidebar'
                            : 'Collapse navigation sidebar'
                    }
                    title={
                        isSidebarCollapsed
                            ? 'Expand navigation sidebar'
                            : 'Collapse navigation sidebar'
                    }
                    className="absolute right-0 top-1/2 z-10 flex h-8 w-8 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-clinic-line bg-white text-clinic-muted shadow-sm transition-colors hover:bg-clinic-canvas hover:text-clinic-blue"
                    onClick={onToggleSidebar}>
                    {isSidebarCollapsed ? (
                        <FiChevronRight />
                    ) : (
                        <FiChevronLeft />
                    )}
                </button>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-start pl-5 sm:pl-6">
                {currentTenant && (
                    <p
                        aria-label="Current clinic"
                        title={currentTenant.name}
                        className="w-full truncate text-xs text-clinic-muted">
                        {currentTenant.name}
                    </p>
                )}
                <h1 className="min-w-0 max-w-full truncate text-lg font-bold text-clinic-ink capitalize">
                    {currentTab === 'user_management'
                        ? 'User & Role Management'
                        : formatModuleLabel(currentTab)}
                </h1>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
                {currentTab === 'patient_list' && (
                    <>
                        <div className="hidden sm:block">
                            <Searchbar
                                value={patientSearch}
                                placeholder="Search patients..."
                                onChange={onPatientSearchChange}
                                onClear={onPatientSearchClear}
                            />
                        </div>
                        <ActionButton
                            action="add"
                            onClick={onAddPatient}
                            containerStyles="rounded-full"
                        />
                    </>
                )}
                {notifications.view && currentTenant && (
                    <StaffNotificationCenter
                        key={JSON.stringify([
                            currentTenant.id,
                            user.id,
                            user.roles,
                            user.permissions,
                        ])}
                        clinicId={currentTenant.id}
                        canMarkRead={notifications.markRead}
                        canOpenAppointment={notifications.openAppointment}
                        canOpenMessage={notifications.openMessage}
                        canOpenTask={notifications.openTask}
                        canOpenInventory={notifications.openInventory}
                        canOpenSupplier={notifications.openSupplier}
                        canOpenPurchaseOrder={notifications.openPurchaseOrder}
                        canOpenSupplierReceipt={
                            notifications.openSupplierReceipt
                        }
                        canOpenSupplierInvoice={
                            notifications.openSupplierInvoice
                        }
                        canOpenPriorAuthorization={
                            notifications.openPriorAuthorization
                        }
                        canOpenInsuranceClaim={notifications.openInsuranceClaim}
                    />
                )}
                <div className="relative">
                    <button
                        type="button"
                        aria-expanded={isAccountMenuOpen}
                        aria-haspopup="menu"
                        aria-label="Account menu"
                        className="flex items-center gap-2 rounded-full p-1.5 text-left transition-colors hover:bg-clinic-canvas sm:gap-3"
                        onClick={() => setIsAccountMenuOpen(isOpen => !isOpen)}>
                        <UserAvatar
                            name={displayName}
                            photoUrl={getUserAvatarUrl(user)}
                        />
                        <span className="hidden min-w-0 sm:block">
                            <span className="block max-w-36 truncate text-xs font-bold text-clinic-ink">
                                {displayName}
                            </span>
                            <span className="block max-w-36 truncate text-[11px] capitalize text-clinic-muted">
                                {getAuthRoleLabel(user)}
                            </span>
                        </span>
                        <FiChevronDown className="hidden text-clinic-muted sm:block" />
                    </button>
                    {isAccountMenuOpen && (
                        <div
                            role="menu"
                            className="absolute right-0 top-full mt-2 w-56 rounded-md border border-clinic-line bg-white p-2 shadow-clinic">
                            {displayEmail && (
                                <p className="truncate px-3 py-2 text-xs text-clinic-muted">
                                    {displayEmail}
                                </p>
                            )}
                            <button
                                type="button"
                                role="menuitem"
                                disabled={isLoggingOut}
                                className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm font-semibold text-clinic-ink hover:bg-clinic-canvas disabled:cursor-not-allowed disabled:opacity-60"
                                onClick={onLogout}>
                                <FiLogOut />
                                {isLoggingOut ? 'Logging out...' : 'Log out'}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </header>
    )
}

export default WorkspaceHeader
