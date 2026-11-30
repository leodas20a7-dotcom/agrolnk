import React, { useState } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Tag,
  Edit3,
  Check,
  TrendingUp,
  Sparkles
} from 'lucide-react';
import { createListing, COMMODITY_IMAGES } from '../../utils/listings';
import { hasSpecificVariety } from '../../data/commodityTaxonomy';
import ProductMediaSlider from '../../components/ui/ProductMediaSlider';

const STORAGE_ACTIVE_PREVIEW_KEY = 'agrolnk_active_listing_preview';

export default function ListingPreview({ currentUser, onNavigate, navState }) {
  const user = currentUser || { name: 'Farmer', id: '', role: 'farmer' };

  const [listingData, setListingData] = useState(() => {
    if (navState?.listingData) {
      try {
        sessionStorage.setItem(STORAGE_ACTIVE_PREVIEW_KEY, JSON.stringify(navState.listingData));
      } catch {}
      return navState.listingData;
    }
    try {
      const stored = sessionStorage.getItem(STORAGE_ACTIVE_PREVIEW_KEY);
      if (stored) return JSON.parse(stored);
    } catch {}
    return null;
  });

  React.useEffect(() => {
    if (navState?.listingData) {
      setListingData(navState.listingData);
      try {
        sessionStorage.setItem(STORAGE_ACTIVE_PREVIEW_KEY, JSON.stringify(navState.listingData));
      } catch {}
    }
  }, [navState?.listingData]);

  const [isPublishing, setIsPublishing] = useState(false);
  const estimatedValue =
    Number(listingData?.quantity || 0) * Number(listingData?.price || 0);

  const handlePublish = () => {
    if (!listingData) return;
    setIsPublishing(true);
    try {
      createListing({
        ...listingData,
        farmerId: user.id,
        farmerName: user.name || 'Farmer Account',
      });
      try {
        sessionStorage.removeItem(STORAGE_ACTIVE_PREVIEW_KEY);
      } catch {}
      setTimeout(() => {
        onNavigate('farmer-my-listings');
      }, 300);
    } catch (err) {
      console.error('Failed to publish listing:', err);
      setIsPublishing(false);
    }
  };

  if (!listingData) {
    return (
      <DashboardLayout currentUser={user} onNavigate={onNavigate}>
        <div className="max-w-xl mx-auto py-16 text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-[#EBF5F0] text-[#10B981] flex items-center justify-center mx-auto shadow-sm">
            <Sparkles className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-[#0B3326] font-heading">
            No Listing Draft Found
          </h2>
          <p className="text-xs text-[#566861] max-w-md mx-auto">
            Please fill out the produce listing wizard to review and publish a new commodity lot.
          </p>
          <Button
            variant="primary"
            size="md"
            icon={ArrowLeft}
            iconPosition="left"
            onClick={() => onNavigate('farmer-create-listing')}
            className="cursor-pointer font-bold"
          >
            Create New Listing
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout currentUser={user} onNavigate={onNavigate}>
      <div className="max-w-3xl mx-auto space-y-8 text-left">
        
        {/* Top Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('farmer-create-listing', { initialData: listingData })}
              title="Return to Edit Details"
              aria-label="Edit Details"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white border border-[#E5EDE8] shadow-2xs hover:bg-[#F8FAF8] text-[#0B3326] flex items-center justify-center shrink-0 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <ArrowLeft className="w-5 h-5 text-[#0B3326]" />
            </button>
            <span className="text-xs sm:text-sm font-bold text-[#0B3326]">
              Edit Details
            </span>
          </div>
          <div className="text-xs text-[#566861]">
            Step <span className="font-bold text-[#0B3326]">2</span> of 2: Preview & Publish
          </div>
        </div>

        {/* Headline */}
        <div className="space-y-1">
          <Badge variant="emerald" size="sm">
            Buyer View Simulation
          </Badge>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
            Preview Listing
          </h1>
          <p className="text-xs sm:text-sm text-[#566861]">
            This is exactly how your produce will appear to verified buyers across the AgrowLink exchange.
          </p>
        </div>

        {/* Main Buyer Perspective Card */}
        <Card className="p-6 sm:p-8 bg-white border border-[#E5EDE8] shadow-md space-y-6">
          
          {/* Produce Media Slider & Header Overlay */}
          <ProductMediaSlider
            media={listingData.images || []}
            commodity={listingData.commodity}
            aspectClassName="h-64 sm:h-80"
            overlayBadges={
              <>
                <Badge variant="dark" size="md" className="font-bold">
                  Grade {listingData.grade}
                </Badge>
                <Badge variant="accent" size="md">
                  {listingData.saleType === 'direct' ? 'DIRECT SALE' : 'LIVE AUCTION'}
                </Badge>
              </>
            }
            bottomOverlay={
              <div className="p-3 rounded-2xl bg-[#0B3326] border border-[#14624A] text-white flex items-center justify-between text-xs shadow-md">
                <span className="flex items-center gap-1.5 text-[#34D399] font-medium">
                  <ShieldCheck className="w-4 h-4 text-[#10B981]" /> Escrow Secured Trading
                </span>
                <span className="font-bold">Ready for Instant Lock</span>
              </div>
            }
          />

          {/* Title & Origin Details */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
                  Fresh {listingData.commodity}
                </h2>
                {hasSpecificVariety(listingData.variety) && (
                  <span className="text-xs font-semibold text-[#10B981]">
                    Variety: {listingData.variety}
                  </span>
                )}
              </div>

              <div className="text-left sm:text-right">
                <span className="text-xs text-[#566861] block">Direct Sale Price</span>
                <span className="text-2xl font-extrabold text-[#0B3326] font-heading">
                  ₹{listingData.price}
                </span>
                <span className="text-xs text-[#566861] ml-1">/ {listingData.unit}</span>
              </div>
            </div>

            <p className="text-xs text-[#566861] flex items-center gap-1">
              <MapPin className="w-4 h-4 text-[#10B981] shrink-0" />
              <span>
                {listingData.village ? `${listingData.village}, ` : ''}
                {listingData.landmark ? `(Near: ${listingData.landmark}), ` : ''}
                {listingData.district}, {listingData.state}
              </span>
            </p>
          </div>

          {/* Specifications Grid */}
          <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] text-center">
            <div>
              <span className="text-[11px] text-[#566861] block font-medium">Lot Volume</span>
              <span className="text-sm font-bold text-[#14211D]">
                {listingData.quantity} {listingData.unit}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#566861] block font-medium">Quality Grade</span>
              <span className="text-sm font-bold text-[#10B981]">
                Grade {listingData.grade}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#566861] block font-medium">Total Lot Value</span>
              <span className="text-sm font-bold text-[#0B3326]">
                ₹{estimatedValue.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* Produce Detailing & Specifications */}
          {listingData.description && (
            <div className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-1.5 text-xs text-[#2D5A47]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0B3326] block">
                Produce Detailing & Special Notes
              </span>
              <p className="leading-relaxed whitespace-pre-line text-[#14211D]">
                {listingData.description}
              </p>
            </div>
          )}

          {/* Trust Guarantee Checklist */}
          <div className="p-4 rounded-2xl bg-[#EBF5F0] border border-[#10B981]/20 space-y-2">
            <div className="flex items-center gap-2 text-xs text-[#0B3326] font-bold">
              <Sparkles className="w-4 h-4 text-[#10B981]" />
              <span>Included with this listing:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#566861]">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                <span>0.25% flat platform fee (no middleman cut)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                <span>100% Escrow deposit before dispatch</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                <span>T+0 payout release upon handover</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                <span>NABL standard assay protection</span>
              </div>
            </div>
          </div>

        </Card>

        {/* Action Controls */}
        <div className="p-6 rounded-3xl bg-white border border-[#E5EDE8] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => onNavigate('farmer-create-listing', { initialData: listingData })}
            icon={Edit3}
            iconPosition="left"
            className="w-full sm:w-auto font-semibold"
          >
            Edit Listing
          </Button>

          <Button
            variant="primary"
            size="lg"
            disabled={isPublishing}
            onClick={handlePublish}
            icon={Check}
            iconPosition="right"
            className="w-full sm:w-auto font-bold py-3 px-8 shadow-sm cursor-pointer"
          >
            {isPublishing ? 'Publishing Lot...' : 'Publish Listing'}
          </Button>
        </div>

      </div>
    </DashboardLayout>
  );
}
