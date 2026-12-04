import React, { useState } from 'react'
import Link from 'next/link'
import { BsFillCalendar3RangeFill, BsPersonRolodex } from 'react-icons/bs'
import { BiSolidReport } from 'react-icons/bi'
import { RiToothFill, RiMenuSearchFill } from 'react-icons/ri'
import { Tabs } from '../Constants'
import { IoSettings } from 'react-icons/io5'
import { GiReceiveMoney } from 'react-icons/gi'
import { Transition } from '@headlessui/react'
import { FaShieldHeart, FaUsersGear } from 'react-icons/fa6'
import {
    TbMessagesFilled,
    TbBuildingWarehouse,
    TbLayoutDashboardFilled,
} from 'react-icons/tb'
import { AppModule, NavigationModule } from '../lib/permissions'
import type { CurrentClinic } from '../lib/auth-session'

const getIcons = (tab: Tabs, active: boolean) => {
    const iconClass = `text-lg ${
        active ? 'text-clinic-blue' : 'text-clinic-muted'
    } font-medium`
    switch (tab) {
        case Tabs.Calendar:
            return <BsFillCalendar3RangeFill className={iconClass} />
        case Tabs.Messages:
            return <TbMessagesFilled className={iconClass} />
        case Tabs.Dashboard:
            return <TbLayoutDashboardFilled className={iconClass} />
        case Tabs.Reports:
            return <BiSolidReport className={iconClass} />
        case Tabs.PatientList:
            return <BsPersonRolodex className={iconClass} />
        case Tabs.Treatments:
            return <RiToothFill className={iconClass} />
        case Tabs.PaymentInformation:
            return <GiReceiveMoney className={iconClass} />
        case Tabs.Settings:
            return <IoSettings className={iconClass} />
        case Tabs.AuditLogs:
            return <RiMenuSearchFill className={iconClass} />
        case Tabs.UserManagement:
            return <FaUsersGear className={iconClass} />
        case Tabs.Insurance:
            return <FaShieldHeart className={iconClass} />
        case Tabs.Stock:
            return <TbBuildingWarehouse className={iconClass} />
    }
}

const Sidebar = ({
    activeTab,
    setActiveTab,
    modules,
    isCollapsed,
    currentTenant,
}: {
    activeTab: AppModule
    setActiveTab: (tab: AppModule) => void
    modules: NavigationModule[]
    isCollapsed: boolean
    currentTenant: CurrentClinic | null
}) => {
    return (
        <aside
            className={`${
                isCollapsed ? 'w-0 md:w-[72px]' : 'w-full md:w-[220px]'
            } min-h-0 shrink-0 overflow-hidden border-r border-clinic-line bg-white py-3 transition-[width] duration-300 ease-in-out md:min-h-[calc(100vh-4rem)]`}>
            <div className="min-h-0 flex-1">
                {!isCollapsed && (
                    <div className="mx-4 mt-2 rounded-md border border-clinic-line bg-clinic-canvas p-3">
                        <p
                            className="truncate text-[11px] font-semibold uppercase text-clinic-muted"
                            title={currentTenant?.name}>
                            {currentTenant?.name ?? 'Clinic workspace'}
                        </p>
                        <p className="mt-1 text-xs text-clinic-ink">
                            Clinic workspace
                        </p>
                    </div>
                )}
                <nav className="mt-3 flex flex-col gap-1 px-2">
                    {modules.map(module => {
                        const isCurrentTab = activeTab === module.id

                        return (
                            <Transition
                                key={module.id}
                                show={true}
                                enter="transition-opacity duration-75"
                                enterFrom="opacity-0"
                                enterTo="opacity-100"
                                leave="transition-opacity duration-150"
                                leaveFrom="opacity-100"
                                leaveTo="opacity-0">
                                <Link
                                    onClick={() => {
                                        setActiveTab(module.id)
                                    }}
                                    href={module.href}
                                    title={
                                        isCollapsed ? module.label : undefined
                                    }
                                    aria-label={module.label}
                                    className={`flex flex-row items-center gap-3 rounded-md px-3 py-3 transition-colors ${
                                        isCollapsed
                                            ? 'md:justify-center md:px-2'
                                            : ''
                                    } ${
                                        isCurrentTab
                                            ? 'bg-clinic-sky text-clinic-blue'
                                            : 'text-clinic-muted hover:bg-clinic-canvas'
                                    }`}>
                                    <span>
                                        {getIcons(module.label, isCurrentTab)}
                                    </span>
                                    <h3
                                        className={`text-sm font-semibold ${
                                            isCollapsed ? 'md:hidden' : ''
                                        } ${
                                            isCurrentTab
                                                ? 'text-clinic-blue'
                                                : 'text-clinic-ink'
                                        }`}>
                                        {module.label}
                                    </h3>
                                </Link>
                            </Transition>
                        )
                    })}
                </nav>
            </div>
        </aside>
    )
}

export default Sidebar
