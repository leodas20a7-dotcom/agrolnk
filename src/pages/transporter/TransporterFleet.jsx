import React, { useState, useMemo } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import FleetVehicleCard from '../../components/transporter/FleetVehicleCard';
import AddEditVehicleModal from '../../components/transporter/AddEditVehicleModal';
import Pagination from '../../components/ui/Pagination';
import ViewModeToggle from '../../components/ui/ViewModeToggle';
import TransporterKycBanner from '../../components/transporter/TransporterKycBanner';
import { useTransporterDesk } from '../../hooks/useTransporterDesk';
import {
  deleteFleetVehicle,
  setPrimaryVehicle
} from '../../utils/fleet';
import {
  Truck,
  PlusCircle,
  CheckCircle2,
  Package
} from 'lucide-react';

export default function TransporterFleet({ currentUser, onNavigate }) {
  const user = currentUser || {
    id: '',
    name: 'Transporter',
    email: '',
    role: 'transporter',
  };

  const {
    fleetVehicles,
    setFleetVehicles,
    primaryVehicle,
    currentKycStatus,
    setCurrentKycStatus,
    inspectingDoc,
    setInspectingDoc,
    isVerificationModalOpen,
    setIsVerificationModalOpen,
    handleOpenKycAction,
  } = useTransporterDesk(user);

  const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('agrolnk_transporter_fleet_viewmode') || 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('agrolnk_transporter_fleet_viewmode', mode);
    } catch {}
  };
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 6;
  const totalPages = Math.ceil(fleetVehicles.length / pageSize) || 1;
  const paginatedFleet = fleetVehicles.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const totalCapacityMt = useMemo(() => {
    const totalKg = fleetVehicles.reduce((sum, v) => sum + (Number(v.maxCapacityKg) || 0), 0);
    return Math.round((totalKg / 1000) * 10) / 10;
  }, [fleetVehicles]);

  const handleAddNewVehicle = () => {
    setEditingVehicle(null);
    setIsVehicleModalOpen(true);
  };

  const handleEditVehicle = (veh) => {
    setEditingVehicle(veh);
    setIsVehicleModalOpen(true);
  };

  const handleDeleteVehicle = async (vehicleId) => {
    if (window.confirm('Are you sure you want to remove this vehicle from your fleet?')) {
      try {
        const updated = await deleteFleetVehicle(user.id, user.email, vehicleId);
        setFleetVehicles(updated);
      } catch (err) {
        console.error('Failed to delete vehicle:', err);
      }
    }
  };

  const handleSetPrimary = async (vehicleId) => {
    try {
      const updated = await setPrimaryVehicle(user.id, user.email, vehicleId);
      setFleetVehicles(updated);
    } catch (err) {
      console.error('Failed to set primary vehicle:', err);
    }
  };

  return (
    <DashboardLayout currentUser={user} onNavigate={onNavigate} currentPage="transporter-fleet">
      <div className="space-y-6 text-left">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EBF5F0] text-[#0B3326] text-[11px] font-bold mb-1.5">
              <Truck className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Commercial Fleet &amp; Drivers</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading tracking-tight">
              My Truck Fleet
            </h1>
            <p className="text-xs sm:text-sm text-[#566861] mt-0.5">
              Save your vehicles and assigned drivers for 1-click filling when quoting freight loads.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <ViewModeToggle
              viewMode={viewMode}
              onViewModeChange={handleSetViewMode}
            />
            <Button
              variant="primary"
              size="md"
              onClick={handleAddNewVehicle}
              className="cursor-pointer shadow-xs font-bold"
            >
              <PlusCircle className="w-4 h-4 mr-1.5" />
              Add Truck
            </Button>
          </div>
        </div>

        {/* Shared KYC Banner */}
        <TransporterKycBanner
          user={user}
          currentKycStatus={currentKycStatus}
          onOpenKycAction={handleOpenKycAction}
          isVerificationModalOpen={isVerificationModalOpen}
          onCloseVerificationModal={() => setIsVerificationModalOpen(false)}
          onVerificationSuccess={() => {
            setIsVerificationModalOpen(false);
            setCurrentKycStatus('pending');
          }}
          inspectingDoc={inspectingDoc}
          onCloseInspectingDoc={() => setInspectingDoc(null)}
        />

        {/* Fleet Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <Card className="p-4 sm:p-5 bg-white border border-[#E5EDE8] space-y-1.5 sm:space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#566861] truncate">Registered Trucks</span>
              <Truck className="w-4 h-4 text-[#10B981] shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0B3326] font-heading">
              {fleetVehicles.length}
            </div>
          </Card>

          <Card className="p-4 sm:p-5 bg-white border border-[#E5EDE8] space-y-1.5 sm:space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#566861] truncate">Total Capacity</span>
              <Package className="w-4 h-4 text-[#10B981] shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0B3326] font-heading">
              {totalCapacityMt > 0 ? `${totalCapacityMt} MT` : '—'}
            </div>
          </Card>

          <Card className="col-span-2 sm:col-span-1 p-4 sm:p-5 bg-white border border-[#E5EDE8] space-y-1.5 sm:space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-semibold text-[#566861] truncate">Primary Dispatch Truck</span>
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
            </div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-[#0B3326] truncate">
              {primaryVehicle ? primaryVehicle.vehicleNumber : 'None Set'}
            </div>
          </Card>
        </div>

        {/* Fleet Cards / Rows */}
        {fleetVehicles.length > 0 ? (
          <div className="space-y-6">
            {viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {paginatedFleet.map((veh) => (
                  <FleetVehicleCard
                    key={veh.id}
                    vehicle={veh}
                    onEdit={handleEditVehicle}
                    onDelete={handleDeleteVehicle}
                    onSetPrimary={handleSetPrimary}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-[#E5EDE8] shadow-xs overflow-hidden divide-y divide-[#E5EDE8]">
                {paginatedFleet.map((veh) => (
                  <div
                    key={veh.id}
                    className="p-4 sm:p-5 hover:bg-[#F8FAF8] transition-colors grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_130px_auto] items-center gap-3 lg:gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-extrabold text-sm text-[#0B3326]">
                          {veh.vehicleNumber}
                        </span>
                        {veh.isPrimary && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EBF5F0] text-[#059669]">
                            Primary
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#566861] truncate">
                        {veh.vehicleType || 'Commercial Truck'} {veh.bodyType ? `• ${veh.bodyType}` : ''}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="text-[10px] uppercase font-bold tracking-wider text-[#566861]">Driver</p>
                      <p className="text-xs font-semibold text-[#0B3326] truncate mt-0.5">
                        {veh.driverName || 'Assigned Driver'} {veh.driverPhone ? `(${veh.driverPhone})` : ''}
                      </p>
                    </div>

                    <div>
                      <p className="text-[10px] uppercase font-bold tracking-wider text-[#566861]">Max Load</p>
                      <p className="text-sm font-extrabold text-[#0B3326] mt-0.5">
                        {Number(veh.maxCapacityKg || 0).toLocaleString('en-IN')} kg
                      </p>
                    </div>

                    <div className="flex items-center gap-2 lg:justify-end flex-wrap">
                      {!veh.isPrimary && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleSetPrimary(veh.id)}
                          className="text-xs font-bold cursor-pointer"
                        >
                          Set Primary
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditVehicle(veh)}
                        className="text-xs font-bold cursor-pointer"
                      >
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDeleteVehicle(veh.id)}
                        className="text-xs font-bold text-red-600 border-red-200 hover:bg-red-50 cursor-pointer"
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={fleetVehicles.length}
              pageSize={pageSize}
            />
          </div>
        ) : (
          <Card className="p-12 text-center border-2 border-dashed border-[#E5EDE8] rounded-3xl space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center mx-auto shadow-xs">
              <Truck className="w-7 h-7 text-[#10B981]" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#0B3326] font-heading">
                No Vehicles in Fleet Yet
              </h3>
              <p className="text-xs text-[#566861] max-w-sm mx-auto">
                Add your trucks and drivers once to assign them with a single click when quoting loads.
              </p>
            </div>
            <div>
              <Button variant="primary" size="md" onClick={handleAddNewVehicle} className="cursor-pointer">
                <PlusCircle className="w-4 h-4 mr-1.5" />
                Add Truck
              </Button>
            </div>
          </Card>
        )}
      </div>

      {isVehicleModalOpen && (
        <AddEditVehicleModal
          isOpen={isVehicleModalOpen}
          currentUser={user}
          vehicle={editingVehicle}
          onClose={() => {
            setIsVehicleModalOpen(false);
            setEditingVehicle(null);
          }}
          onSuccess={(updatedFleet) => {
            setFleetVehicles(updatedFleet);
          }}
        />
      )}
    </DashboardLayout>
  );
}
