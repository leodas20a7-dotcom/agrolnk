import React, { useState, useRef, useEffect } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import Button from '../components/ui/Button';

function getLoopMetrics(el) {
  const roleCount = el ? Math.floor(el.children.length / 3) : 0;
  if (!el || roleCount === 0 || el.children.length <= roleCount) {
    return { setWidth: 0, stepWidth: 276 };
  }
  const first = el.children[0];
  const second = el.children[1];
  const cycleStart = el.children[roleCount];
  return {
    setWidth: cycleStart.offsetLeft - first.offsetLeft,
    stepWidth: second ? second.offsetLeft - first.offsetLeft : 276,
  };
}

function normalizeLoopPosition(el, accumulatedRef) {
  const { setWidth } = getLoopMetrics(el);
  if (!setWidth) return 0;

  let pos = el.scrollLeft;
  if (pos < setWidth * 0.5) {
    pos += setWidth;
    el.scrollLeft = pos;
    accumulatedRef.current = pos;
  } else if (pos >= setWidth * 2) {
    pos -= setWidth;
    el.scrollLeft = pos;
    accumulatedRef.current = pos;
  }
  return pos;
}

export default function RoleSelection({ onNavigate, navState }) {
  const [selectedRole, setSelectedRole] = useState(() => {
    return navState?.initialRole || localStorage.getItem('selectedRole') || 'farmer';
  });

  const sliderRef = useRef(null);
  const [isPaused, setIsPaused] = useState(false);
  const accumulatedRef = useRef(0);
  const isHoveredRef = useRef(false);
  const isTouchingRef = useRef(false);
  const isArrowScrollingRef = useRef(false);
  const arrowTimeoutRef = useRef(null);
  const lastUserScrollTimeRef = useRef(0);

  const roles = [
    {
      id: 'farmer',
      title: 'Farmer',
      tooltip: 'Farmer / Producer',
      headline: 'Sell produce directly',
      description: 'List harvest lots, run digital auctions, and receive guaranteed escrow payouts.',
      iconEmoji: '🌾',
      badge: 'Zero Commission',
      bgLight: '#EBF5F0',
      highlights: ['Direct fixed pricing', 'Live clock auctions'],
    },
    {
      id: 'fpo',
      title: 'FPO / Organisation',
      tooltip: 'Farmer Producer Organisation (FPO)',
      headline: 'Producer collective',
      description: 'Aggregate member harvest lots, run institutional auctions, and access working capital.',
      iconEmoji: '🏢',
      badge: 'Organisation',
      bgLight: '#EBF5F0',
      highlights: ['Bulk crop aggregation', 'Guaranteed escrow payout'],
    },
    {
      id: 'food_processor',
      title: 'Food Processor',
      tooltip: 'Food Processor',
      headline: 'Process & trade at scale',
      description: 'Source raw agricultural commodities directly from farmgates, and market finished processed goods.',
      iconEmoji: '🏭',
      badge: 'Dual Trader',
      bgLight: '#FEF3C7',
      highlights: ['Source raw commodities', 'Sell processed products'],
    },
    {
      id: 'buyer',
      title: 'Buyer',
      tooltip: 'Wholesale Buyer & Processor',
      headline: 'Source verified crops',
      description: 'Discover quality produce, place direct orders, and participate in live auctions.',
      iconEmoji: '🛒',
      badge: 'Verified Grades',
      bgLight: '#F2FBF6',
      highlights: ['NABL verified quality', 'Transparent prices'],
    },
    {
      id: 'financier',
      title: 'Financial Institution',
      buttonTitle: 'Financier',
      tooltip: 'Financial Institution',
      headline: 'Trade credit & advances',
      description: 'Deploy working capital into verified, escrow-backed trade invoices.',
      iconEmoji: '💰',
      badge: 'Escrow Backed',
      bgLight: '#EFF6FF',
      highlights: ['Institutional security', 'Automated settlement'],
    },
    {
      id: 'transporter',
      title: 'Transporter',
      tooltip: 'Logistics Transporter',
      headline: 'Move freight & earn',
      description: 'Accept farmgate freight jobs, manage routes, and receive guaranteed freight pay.',
      iconEmoji: '🚚',
      badge: 'Guaranteed Freight',
      bgLight: '#FEF3C7',
      highlights: ['Farmgate load jobs', 'Instant trip payment'],
    },
    {
      id: 'warehouse',
      title: 'Warehouse',
      tooltip: 'Warehouse Operator',
      headline: 'Certified storage hub',
      description: 'Operate certified storage chambers, issue digital receipts, and manage lots.',
      iconEmoji: '🏭',
      badge: 'WDRA Certified',
      bgLight: '#F3E8FF',
      highlights: ['Digital storage receipts', 'Cold chain telemetry'],
    },
  ];

  // Render 3 identical sets of cards so both left & right scrolling wrap seamlessly
  // (Farmer follows Warehouse, and Warehouse precedes Farmer in a continuous loop)
  const loopedRoles = [0, 1, 2].flatMap((copyIdx) =>
    roles.map((role) => ({ ...role, _loopKey: `${copyIdx}-${role.id}` }))
  );

  // Start in the middle cycle so both left and right movements wrap infinitely
  useEffect(() => {
    const el = sliderRef.current;
    if (!el) return;

    const { setWidth } = getLoopMetrics(el);
    if (setWidth > 0) {
      el.scrollLeft = setWidth;
      accumulatedRef.current = setWidth;
    }

    const handleResize = () => {
      if (!sliderRef.current) return;
      const pos = normalizeLoopPosition(sliderRef.current, accumulatedRef);
      if (pos) accumulatedRef.current = pos;
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (arrowTimeoutRef.current) clearTimeout(arrowTimeoutRef.current);
    };
  }, []);

  // Smooth continuous circular horizontal movement (Warehouse -> Farmer -> FPO -> ...)
  useEffect(() => {
    let animationFrameId;
    const speed = 0.55; // Pixels per frame (~33px per second)

    const step = () => {
      const el = sliderRef.current;
      const isInertiaActive = Date.now() - lastUserScrollTimeRef.current < 350;
      if (!isPaused && !isArrowScrollingRef.current && !isInertiaActive && el) {
        const { setWidth } = getLoopMetrics(el);
        if (setWidth > 0) {
          accumulatedRef.current += speed;
          if (accumulatedRef.current >= setWidth * 2) {
            accumulatedRef.current -= setWidth;
          } else if (accumulatedRef.current < setWidth) {
            accumulatedRef.current += setWidth;
          }
          el.scrollLeft = accumulatedRef.current;
        }
      }
      animationFrameId = requestAnimationFrame(step);
    };

    animationFrameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animationFrameId);
  }, [isPaused]);

  const handleCarouselScroll = () => {
    const el = sliderRef.current;
    if (!el || isArrowScrollingRef.current) return;

    // Ignore async scroll events caused solely by sub-pixel auto-scroll frames
    if (!isPaused && Math.abs(el.scrollLeft - accumulatedRef.current) <= 3) {
      return;
    }

    lastUserScrollTimeRef.current = Date.now();
    const normalized = normalizeLoopPosition(el, accumulatedRef);
    accumulatedRef.current = normalized || el.scrollLeft;
  };

  const smoothScrollByDelta = (delta) => {
    const el = sliderRef.current;
    if (!el || Math.abs(delta) < 1) return;

    const { setWidth } = getLoopMetrics(el);
    if (arrowTimeoutRef.current) clearTimeout(arrowTimeoutRef.current);
    isArrowScrollingRef.current = true;
    setIsPaused(true);

    // Pre-shift into the middle band so smooth scroll stays safely within [setWidth, 2 * setWidth)
    if (setWidth > 0) {
      if (delta < 0 && el.scrollLeft + delta < setWidth) {
        const nextPos = el.scrollLeft + setWidth;
        el.scrollLeft = nextPos;
        accumulatedRef.current = nextPos;
      } else if (delta > 0 && el.scrollLeft + delta >= setWidth * 2) {
        const nextPos = el.scrollLeft - setWidth;
        el.scrollLeft = nextPos;
        accumulatedRef.current = nextPos;
      }
    }

    el.scrollBy({ left: delta, behavior: 'smooth' });

    // Sync position once smooth scroll completes
    arrowTimeoutRef.current = setTimeout(() => {
      if (sliderRef.current) {
        const pos = normalizeLoopPosition(sliderRef.current, accumulatedRef);
        accumulatedRef.current = pos || sliderRef.current.scrollLeft;
      }
      isArrowScrollingRef.current = false;
      if (!isHoveredRef.current && !isTouchingRef.current) {
        setIsPaused(false);
      }
    }, 480);
  };

  const scroll = (direction) => {
    const el = sliderRef.current;
    if (!el) return;

    const { stepWidth } = getLoopMetrics(el);
    smoothScrollByDelta(direction === 'left' ? -stepWidth : stepWidth);
  };

  const ensureCardFullyVisible = (cardEl) => {
    const el = sliderRef.current;
    if (!el || !cardEl) return;

    const containerRect = el.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const maxSafePad = Math.max(8, (containerRect.width - cardRect.width) / 2);
    const safePad = Math.min(28, maxSafePad);

    let delta = 0;
    if (cardRect.left < containerRect.left + safePad) {
      delta = cardRect.left - (containerRect.left + safePad);
    } else if (cardRect.right > containerRect.right - safePad) {
      delta = cardRect.right - (containerRect.right - safePad);
    }

    smoothScrollByDelta(delta);
  };

  const handleSelectRole = (roleId, cardEl) => {
    setSelectedRole(roleId);
    ensureCardFullyVisible(cardEl);
    try {
      localStorage.setItem('selectedRole', roleId);
    } catch (err) {
      console.error('Failed to store selected role in localStorage:', err);
    }
  };

  const handleContinue = () => {
    if (!selectedRole) return;
    try {
      localStorage.setItem('selectedRole', selectedRole);
    } catch (err) {
      console.error('Failed to store selected role:', err);
    }
    onNavigate('login', { initialRegister: true, role: selectedRole });
  };

  const selectedRoleObj = roles.find((r) => r.id === selectedRole);

  return (
    <div className="min-h-screen sm:h-screen sm:max-h-screen bg-[#F8FAF8] flex flex-col justify-between p-4 sm:p-6 lg:p-7 select-none overflow-x-hidden">

      {/* 1. Top Header */}
      <header className="max-w-7xl w-full mx-auto flex items-center justify-between gap-2 shrink-0">
        <div className="flex justify-start shrink-0">
          <button
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#566861] hover:text-[#0B3326] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="sm:hidden">Back</span>
            <span className="hidden sm:inline">Back to Home</span>
          </button>
        </div>

        <div className="flex-1 text-center px-2">
          <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-[#0B3326] font-heading whitespace-nowrap">
            Join With Us
          </h1>
        </div>

        <div className="flex justify-end text-xs sm:text-sm text-[#566861] shrink-0">
          Step <span className="font-bold text-[#0B3326] ml-1 mr-1">1</span> of 2
        </div>
      </header>

      {/* 2. Main Content Center */}
      <main className="max-w-7xl w-full mx-auto my-auto text-center space-y-4 sm:space-y-6 flex flex-col justify-center">

        {/* Subtitle */}
        <div className="max-w-2xl mx-auto px-4">
          <p className="text-sm sm:text-lg font-bold text-[#0B3326]">
            How will you participate in the digital agricultural exchange?
          </p>
        </div>

        {/* Carousel Container with Left / Right Slider Arrows */}
        <div className="relative w-full px-2 sm:px-6">

          {/* Left Arrow Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scroll('left');
            }}
            aria-label="Scroll left"
            className="absolute -left-1 sm:left-0 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white shadow-lg border border-[#E5EDE8] flex items-center justify-center transition-all duration-200 cursor-pointer text-[#0B3326] hover:bg-[#F2FBF6] hover:border-[#10B981] hover:scale-110 active:scale-95 active:bg-[#EBF5F0]"
          >
            <ChevronLeft className="w-6 h-6 stroke-[2.5]" />
          </button>

          {/* 7 Cards Circular Horizontal Slider with 3D Perspective and seamless auto-movement */}
          <div
            ref={sliderRef}
            onScroll={handleCarouselScroll}
            onMouseEnter={() => {
              isHoveredRef.current = true;
              setIsPaused(true);
            }}
            onMouseLeave={() => {
              isHoveredRef.current = false;
              if (!isArrowScrollingRef.current && !isTouchingRef.current) {
                setIsPaused(false);
              }
            }}
            onTouchStart={() => {
              isTouchingRef.current = true;
              setIsPaused(true);
            }}
            onTouchEnd={() => {
              isTouchingRef.current = false;
              if (!isArrowScrollingRef.current && !isHoveredRef.current) {
                setIsPaused(false);
              }
            }}
            className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar py-3 px-3 sm:px-4 text-left"
            style={{
              perspective: '1200px',
            }}
          >
            {loopedRoles.map((r, idx) => {
              const isSelected = selectedRole === r.id;

              return (
                <div
                  key={r._loopKey}
                  onClick={(e) => handleSelectRole(r.id, e.currentTarget)}
                  title={r.tooltip || r.title}
                  style={{
                    animationDelay: `${(idx % roles.length) * 50}ms`,
                    transformStyle: 'preserve-3d',
                  }}
                  className={`animate-slide-up-fade relative flex-shrink-0 w-[240px] sm:w-[250px] lg:w-[260px] p-4 sm:p-5 rounded-2xl cursor-pointer transition-all duration-300 border-2 bg-white flex flex-col justify-between group select-none hover:[transform:rotateY(-4deg)_translateY(-6px)] ${
                    isSelected
                      ? 'border-[#10B981] shadow-xl ring-4 ring-[#10B981]/20 bg-[#F2FBF6]/40 -translate-y-1.5 [transform:rotateY(-2deg)]'
                      : 'border-[#E5EDE8] hover:border-[#10B981]/60 hover:shadow-lg [transform:rotateY(-1deg)]'
                  }`}
                >
                  <div className="space-y-3 sm:space-y-3.5">
                    {/* Top Row: Badge & Radio Circle Indicator */}
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EBF5F0] text-[#0B3326]">
                        {r.badge}
                      </span>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                          isSelected
                            ? 'bg-[#10B981] border-[#10B981] text-white shadow-xs scale-105'
                            : 'border-[#E5EDE8] bg-white group-hover:border-[#10B981]/50'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3] animate-in zoom-in-50 duration-150" />}
                      </div>
                    </div>

                    {/* Icon & Title */}
                    <div className="space-y-1.5">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shadow-2xs transition-transform duration-300 group-hover:scale-110"
                        style={{ backgroundColor: r.bgLight }}
                      >
                        <span className="transition-transform duration-200 group-hover:rotate-6">{r.iconEmoji}</span>
                      </div>

                      <div>
                        <h3 className="text-base font-bold text-[#0B3326] font-heading leading-snug">
                          {r.title}
                        </h3>
                        <p className="text-[11px] font-semibold text-[#10B981]">
                          {r.headline}
                        </p>
                      </div>
                    </div>

                    {/* Description */}
                    <p className="text-[11px] text-[#566861] leading-relaxed line-clamp-3">
                      {r.description}
                    </p>

                    {/* Highlights bullet list */}
                    <div className="pt-2 border-t border-[#E5EDE8] space-y-1.5">
                      {r.highlights.map((h, i) => (
                        <div key={i} className="flex items-center gap-1.5 text-[10.5px] text-[#14211D]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
                          <span className="font-medium truncate">{h}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bottom Button inside Card */}
                  <div className="pt-3.5 mt-auto">
                    <div
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold text-center transition-all ${
                        isSelected
                          ? 'bg-[#10B981] text-white shadow-xs'
                          : 'bg-[#F8FAF8] text-[#566861] group-hover:bg-[#EBF5F0] group-hover:text-[#0B3326]'
                      }`}
                    >
                      {isSelected ? '✓ Selected' : `Select ${r.buttonTitle || r.title}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Arrow Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              scroll('right');
            }}
            aria-label="Scroll right"
            className="absolute -right-1 sm:right-0 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white shadow-lg border border-[#E5EDE8] flex items-center justify-center transition-all duration-200 cursor-pointer text-[#0B3326] hover:bg-[#F2FBF6] hover:border-[#10B981] hover:scale-110 active:scale-95 active:bg-[#EBF5F0]"
          >
            <ChevronRight className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>

        {/* Action Controls - Large Green Pill Button like Image 2 */}
        <div className="pt-2 max-w-sm mx-auto w-full space-y-2 animate-slide-up-fade" style={{ animationDelay: '350ms' }}>
          <Button
            variant="accent"
            size="md"
            disabled={!selectedRole}
            onClick={handleContinue}
            className="w-full justify-center text-sm font-bold py-3 rounded-xl shadow-md shadow-[#10B981]/25 hover:shadow-lg hover:shadow-[#10B981]/35 cursor-pointer group bg-[#10B981] hover:bg-[#0ea371]"
            icon={ArrowRight}
            iconPosition="right"
          >
            {selectedRoleObj
              ? `Continue as ${selectedRoleObj.buttonTitle || selectedRoleObj.title}`
              : 'Select a role to continue'}
          </Button>

          <p className="text-xs text-[#566861]">
            Already have an account?{' '}
            <button
              onClick={() => onNavigate('login')}
              className="font-bold text-[#0B3326] hover:text-[#10B981] transition-colors cursor-pointer underline"
            >
              Sign In
            </button>
          </p>
        </div>

      </main>

      {/* 3. Bottom Footer */}
      <footer className="max-w-6xl w-full mx-auto text-center text-[10.5px] text-[#566861]/80 shrink-0 py-1">
        <span>AgrowLink Secure Agricultural Digital Exchange • Next Step: Account Verification</span>
      </footer>

    </div>
  );
}

