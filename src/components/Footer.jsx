import React, { useState } from 'react';
import { ShieldCheck, Mail, Phone, MapPin, ClipboardCheck, CheckCircle2, Lock } from 'lucide-react';
import logoImg from '../assets/Logo.jpeg';
import Modal from './ui/Modal';
import Button from './ui/Button';

const POLICY_DETAILS = {
  assay: {
    title: 'Quality Assay & NABL Inspection',
    subtitle: 'Verified produce grading before settlement release',
    icon: ClipboardCheck,
    points: [
      'Every listed harvest lot records grade, variety, and origin district before entering the exchange.',
      'Buyers can request an official NABL-certified physical quality assay (moisture %, grade purity, and lab certificate PDF) during order verification.',
      'If delivered goods differ materially from the assayed grade, buyers can open an inspection dispute before escrow release for admin arbitration.',
    ],
  },
  escrow: {
    title: 'Trust & Escrow Protection Policy',
    subtitle: 'How AgrowLink secures funds and produce payouts',
    icon: Lock,
    points: [
      '100% of buyer order payments are deposited into a protected nodal escrow account (via Razorpay or verified bank VAN/UTR) prior to dispatch.',
      'Escrow funds remain locked throughout transit and are never released to the seller until consignment arrival is confirmed.',
      'Upon delivery sign-off and final verification call, net settlement is released directly to the farmer/FPO bank account with an official UTR receipt.',
    ],
  },
};

export default function Footer({ onNavigate, onScrollToSection }) {
  const [activePolicy, setActivePolicy] = useState(null);

  const handleSectionClick = (e, sectionId, options = {}) => {
    e.preventDefault();
    if (onScrollToSection) {
      onScrollToSection(sectionId, options);
    } else {
      const targetEl = options.role
        ? document.getElementById(`stakeholder-${options.role}`) || document.getElementById(sectionId)
        : document.getElementById(sectionId);
      targetEl?.scrollIntoView({ behavior: 'smooth', block: options.role ? 'center' : 'start' });
    }
  };

  const currentPolicy = activePolicy ? POLICY_DETAILS[activePolicy] : null;

  return (
    <footer className="bg-[#061B14] text-white border-t border-[#0F4A37] pt-16 pb-12 text-left">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Main Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
          
          {/* Col 1: Brand Info */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              <img
                src={logoImg}
                alt="AgrowLink Logo"
                className="w-10 h-10 object-contain rounded-xl bg-white p-0.5 shadow-xs"
              />
              <div>
                <span className="text-xl font-bold tracking-tight text-white font-heading">
                  AgrowLink
                </span>
                <span className="block text-[10px] font-semibold text-[#10B981] uppercase tracking-widest">
                  Agricultural Digital Exchange
                </span>
              </div>
            </div>

            <p className="text-xs text-white/70 leading-relaxed max-w-sm">
              Empowering farmers, buyers, and financial partners with a high-trust digital marketplace for direct trade and live auctions.
            </p>

            <div className="flex items-center gap-2 text-xs text-[#34D399] font-medium pt-2">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              <span>NABL Assayed & Escrow Protected Trading</span>
            </div>

            <div className="pt-2 space-y-1.5 text-xs text-white/70">
              <a
                href="mailto:support@agrowlink.in"
                className="flex items-center gap-2 hover:text-white transition-colors w-fit"
              >
                <Mail className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span>support@agrowlink.in</span>
              </a>
              <a
                href="tel:+919840012345"
                className="flex items-center gap-2 hover:text-white transition-colors w-fit"
              >
                <Phone className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span>+91 98400 12345</span>
              </a>
              <div className="flex items-center gap-2 text-white/65">
                <MapPin className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                <span>Chennai, Tamil Nadu, India</span>
              </div>
            </div>
          </div>

          {/* Col 2: Marketplace */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#34D399]">Marketplace</h4>
            <ul className="space-y-2 text-xs text-white/70">
              <li><a href="#marketplace" onClick={(e) => handleSectionClick(e, 'marketplace', { tab: 'direct' })} className="hover:text-white transition-colors cursor-pointer">Direct Sales</a></li>
              <li><a href="#marketplace" onClick={(e) => handleSectionClick(e, 'marketplace', { tab: 'auctions' })} className="hover:text-white transition-colors cursor-pointer">Live Auctions</a></li>
              <li><button type="button" onClick={() => setActivePolicy('assay')} className="hover:text-white transition-colors text-left cursor-pointer">Quality Assay Reports</button></li>
            </ul>
          </div>

          {/* Col 3: Stakeholders */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#34D399]">Stakeholders</h4>
            <ul className="space-y-2 text-xs text-white/70">
              <li><a href="#stakeholder-farmer" onClick={(e) => handleSectionClick(e, 'stakeholders', { role: 'farmer' })} className="hover:text-white transition-colors cursor-pointer">For Farmers & FPOs</a></li>
              <li><a href="#stakeholder-buyer" onClick={(e) => handleSectionClick(e, 'stakeholders', { role: 'buyer' })} className="hover:text-white transition-colors cursor-pointer">For Commodity Buyers</a></li>
              <li><a href="#stakeholder-financier" onClick={(e) => handleSectionClick(e, 'stakeholders', { role: 'financier' })} className="hover:text-white transition-colors cursor-pointer">For Financial Institutions</a></li>
            </ul>
          </div>

          {/* Col 4: Platform & Support */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#34D399]">Platform</h4>
            <ul className="space-y-2 text-xs text-white/70">
              <li><button type="button" onClick={() => onNavigate?.('login')} className="hover:text-white transition-colors text-left cursor-pointer">Sign In</button></li>
              <li><button type="button" onClick={() => onNavigate?.('register')} className="hover:text-white transition-colors text-left cursor-pointer">Create Account</button></li>
              <li><button type="button" onClick={() => setActivePolicy('escrow')} className="hover:text-white transition-colors text-left cursor-pointer">Trust & Escrow Policy</button></li>
            </ul>
          </div>

        </div>

        {/* Bottom Copyright & Status */}
        <div className="pt-8 border-t border-[#14624A]/40 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/50">
          <p>© {new Date().getFullYear()} AgrowLink Inc. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 text-white/70">
              <span className="w-2 h-2 rounded-full bg-[#10B981]" /> All Systems Operational
            </span>
          </div>
        </div>

      </div>

      {currentPolicy && (
        <Modal
          isOpen={Boolean(currentPolicy)}
          onClose={() => setActivePolicy(null)}
          title={currentPolicy.title}
          subtitle={currentPolicy.subtitle}
          icon={currentPolicy.icon}
          maxWidth="max-w-lg"
          footer={(
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setActivePolicy(null)}
                className="cursor-pointer"
              >
                Close
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setActivePolicy(null);
                  onNavigate?.('register');
                }}
                className="cursor-pointer"
              >
                Join AgrowLink
              </Button>
            </>
          )}
        >
          <div className="space-y-3 text-xs sm:text-sm text-[#566861] leading-relaxed">
            {currentPolicy.points.map((point, idx) => (
              <div key={idx} className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8]">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span className="text-[#14211D]">{point}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </footer>
  );
}
