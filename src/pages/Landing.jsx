import React, { useState } from 'react';
import Navbar from '../components/Navbar';
import HeroSection from '../components/HeroSection';
import EcosystemFlow from '../components/EcosystemFlow';
import SellingMethods from '../components/SellingMethods';
import Stakeholders from '../components/Stakeholders';
import NetworkPortfolio from '../components/NetworkPortfolio';
import MissionBanner from '../components/MissionBanner';
import Footer from '../components/Footer';

export default function Landing({ onNavigate }) {
  const [marketTab, setMarketTab] = useState('direct');
  const [highlightedRole, setHighlightedRole] = useState(null);

  const scrollToSection = (sectionId, options = {}) => {
    const resolvedOptions = typeof options === 'string' ? { tab: options } : options;
    if (resolvedOptions.tab) {
      setMarketTab(resolvedOptions.tab);
    }
    if (resolvedOptions.role) {
      setHighlightedRole(resolvedOptions.role);
      const roleCardEl = document.getElementById(`stakeholder-${resolvedOptions.role}`);
      if (roleCardEl) {
        roleCardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    const el = document.getElementById(sectionId);
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAF8] text-[#14211D]">
      {/* Sticky Header Navigation */}
      <Navbar onNavigate={onNavigate} onScrollToSection={scrollToSection} />

      <main className="flex-1">
        {/* Step 5: Hero Section */}
        <HeroSection
          onExplore={() => scrollToSection('marketplace')}
          onJoin={() => onNavigate('register')}
        />

        {/* Step 6: Visual Ecosystem */}
        <EcosystemFlow />

        {/* Step 7: Direct Sale & Live Auction Real-time Floor */}
        <SellingMethods
          onNavigate={onNavigate}
          activeTab={marketTab}
          onTabChange={setMarketTab}
          onExploreDirect={() => onNavigate('register', { initialRole: 'buyer' })}
          onExploreAuction={() => onNavigate('register', { initialRole: 'buyer' })}
        />

        {/* Step 8: Stakeholders Breakdown */}
        <Stakeholders
          highlightedRole={highlightedRole}
          onSelectRole={(role) => onNavigate('register', { initialRole: role })}
        />

        {/* Step 8b: All-India Read-Only Network Portfolio */}
        <NetworkPortfolio onJoin={() => onNavigate('register')} />

        {/* Step 9: Mission & Core Value Pillars */}
        <MissionBanner onJoin={() => onNavigate('register')} />
      </main>

      {/* Footer */}
      <Footer onNavigate={onNavigate} onScrollToSection={scrollToSection} />
    </div>
  );
}
