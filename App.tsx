import React, { useState, useEffect, useRef } from 'react';
import { Settings2, Navigation2, Search, AlertTriangle, History, MapPin, Ruler, RefreshCw, Sparkles, Play, StopCircle, ArrowUpRight, ArrowDownRight, X, Menu, Zap, Mountain, Timer, Footprints, Video, Aperture, ChevronUp, Download, Info, Activity, Navigation } from 'lucide-react';
import MapComponent from './components/MapComponent';
import ElevationChart from './components/ElevationChart';
import ChatAssistant from './components/ChatAssistant';
import SettingsModal from './components/SettingsModal';
import ReportModal from './components/ReportModal';
import HistoryModal from './components/HistoryModal';
import RouteComparisonModal from './components/RouteComparisonModal';
import ProjectInfoModal from './components/ProjectInfoModal';
import { UserProfile, UserMobilityType, Coordinate, RouteOption, IssueReport, IssueType, RouteHistoryItem } from './types';
import { calculateRoutes } from './services/mockRoutingService';
import { analyzeRouteSafety } from './services/geminiService';
import { searchLocation, getPlaceSuggestions, PlaceSuggestion } from './services/geocodingService';

const DEFAULT_LOCATION: Coordinate = { lat: 41.0082, lng: 28.9784 }; // Istanbul Default
const OFF_ROUTE_THRESHOLD_METERS = 30;

// Helper to calculate distance
const getDistanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371e3; 
  const φ1 = lat1 * Math.PI/180;
  const φ2 = lat2 * Math.PI/180;
  const Δφ = (lat2-lat1) * Math.PI/180;
  const Δλ = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ/2) * Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
};

// Audio Alert
const playOffRouteSound = () => {
  if (typeof window === 'undefined') return;
  const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContext) return;
  const ctx = new AudioContext();
  const playBeep = (startTime: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, startTime);
    osc.frequency.exponentialRampToValueAtTime(150, startTime + 0.3);
    gain.gain.setValueAtTime(0.5, startTime);
    gain.gain.linearRampToValueAtTime(0, startTime + 0.3);
    osc.start(startTime);
    osc.stop(startTime + 0.3);
  };
  playBeep(ctx.currentTime);
  playBeep(ctx.currentTime + 0.4);
};

// Haptic Feedback Helper for Android
const vibrate = (pattern: number | number[] = 10) => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(pattern);
  }
};

const App: React.FC = () => {
  // --- State ---
  const [profile, setProfile] = useState<UserProfile>({
    mobilityType: UserMobilityType.MANUAL_WHEELCHAIR,
    maxSlopeTolerance: 6,
    avoidCurbs: true,
    preferElevators: true,
  });

  const [currentLocation, setCurrentLocation] = useState<Coordinate>(DEFAULT_LOCATION);
  const [usingDefaultLocation, setUsingDefaultLocation] = useState<boolean>(false);
  const [destination, setDestination] = useState<Coordinate | null>(null);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [isReportingMode, setIsReportingMode] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [tempReportLocation, setTempReportLocation] = useState<Coordinate | null>(null);
  const [reports, setReports] = useState<IssueReport[]>([]);
  const [isNavigating, setIsNavigating] = useState(false);
  const [isOffRoute, setIsOffRoute] = useState(false);
  const [remainingDistance, setRemainingDistance] = useState<number>(0);
  const [remainingTime, setRemainingTime] = useState<number>(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationPath, setSimulationPath] = useState<Coordinate[]>([]);
  const [simulationIndex, setSimulationIndex] = useState(0);
  const [routeHistory, setRouteHistory] = useState<RouteHistoryItem[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isComparisonOpen, setIsComparisonOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const simulationIntervalRef = useRef<any>(null);
  const prevReportsLengthRef = useRef(0);

  // --- Logic ---
  const getUserLocation = () => {
    if (!navigator.geolocation) {
      setUsingDefaultLocation(true);
      showNotification("Konum servisi desteklenmiyor. Varsayılan konum kullanılıyor.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCurrentLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setUsingDefaultLocation(false);
      },
      (err) => {
        console.warn("Location error:", err);
        setUsingDefaultLocation(true);
        if (currentLocation.lat === DEFAULT_LOCATION.lat) setCurrentLocation(DEFAULT_LOCATION);
        
        let msg = "Konum alınamadı. Varsayılan konum kullanılıyor.";
        if (err.code === 1) msg = "Konum izni reddedildi. Demo modu aktif.";
        else if (err.code === 2) msg = "Konum bilgisine ulaşılamıyor.";
        else if (err.code === 3) msg = "Konum isteği zaman aşımına uğradı.";
        showNotification(msg);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  useEffect(() => { getUserLocation(); }, []);

  // Check if running as standalone app
  useEffect(() => {
    const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || 
                             (window.navigator as any).standalone === true;
    setIsStandalone(isStandaloneMode);
  }, []);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallClick = () => {
    vibrate(20);
    if (!installPrompt) {
      showNotification("Tarayıcı menüsünden 'Ana Ekrana Ekle'yi seçin");
      return;
    }
    installPrompt.prompt();
    installPrompt.userChoice.then((choiceResult: any) => {
      if (choiceResult.outcome === 'accepted') {
        setInstallPrompt(null);
      }
    });
  };

  useEffect(() => {
    const saved = localStorage.getItem('routeHistory');
    if (saved) setRouteHistory(JSON.parse(saved));
    const savedReports = localStorage.getItem('issueReports');
    if (savedReports) {
        const parsedReports = JSON.parse(savedReports);
        setReports(parsedReports);
        prevReportsLengthRef.current = parsedReports.length;
    }
  }, []);

  useEffect(() => { localStorage.setItem('issueReports', JSON.stringify(reports)); }, [reports]);

  // Autocomplete Suggestions Debounce
  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (searchQuery.length > 2) {
        const results = await getPlaceSuggestions(searchQuery);
        setSuggestions(results);
        setShowSuggestions(true);
      } else {
        setSuggestions([]);
        setShowSuggestions(false);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery]);

  // Enhanced Navigation Tracking
  useEffect(() => {
    if (isNavigating) {
      if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current);
      
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const newPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setCurrentLocation(newPos);
          
          if (destination) {
            const dist = getDistanceMeters(newPos.lat, newPos.lng, destination.lat, destination.lng);
            const estimatedRoadDist = Math.round(dist * 1.2);
            setRemainingDistance(estimatedRoadDist);
            setRemainingTime(Math.ceil(estimatedRoadDist / 50));
            
            if (dist < 15) {
                showNotification("🎉 Hedefe ulaştınız!");
                vibrate([200, 200, 200]);
                setIsNavigating(false);
            }
          }
          
          if (selectedRouteId) {
            const route = routes.find(r => r.id === selectedRouteId);
            if (route) checkRouteDeviation(newPos, route);
          }
        },
        (err) => console.error("Watch error:", err),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 5000 }
      );
    } else {
      if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
      setIsOffRoute(false);
    }
    return () => { if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current); };
  }, [isNavigating, selectedRouteId, routes, destination]);

  useEffect(() => {
    if (isSimulating && simulationPath.length > 0) {
      let index = 0;
      setSimulationIndex(0);
      simulationIntervalRef.current = setInterval(() => {
        if (index >= simulationPath.length) { stopSimulation(); return; }
        const nextPoint = simulationPath[index];
        setCurrentLocation({ lat: nextPoint.lat, lng: nextPoint.lng });
        if (destination) {
            const dist = getDistanceMeters(nextPoint.lat, nextPoint.lng, destination.lat, destination.lng);
            setRemainingDistance(Math.round(dist));
            setRemainingTime(Math.ceil(dist / 50));
        }
        setSimulationIndex(index);
        index++;
      }, 300);
    }
    return () => { if (simulationIntervalRef.current) clearInterval(simulationIntervalRef.current); };
  }, [isSimulating, simulationPath]);

  useEffect(() => {
    if (isNavigating && isOffRoute) {
      playOffRouteSound();
      vibrate([200, 100, 200, 100]);
    }
  }, [isOffRoute, isNavigating]);

  useEffect(() => {
    const hasNewReports = reports.length > prevReportsLengthRef.current;
    prevReportsLengthRef.current = reports.length;

    if (isNavigating && destination && (isOffRoute || hasNewReports)) {
       const timer = setTimeout(async () => {
           const msg = isOffRoute 
               ? "⚠️ Rota dışındasınız. Yeniden hesaplanıyor..." 
               : "🛑 Yeni engel bildirildi. Rota güncelleniyor...";
           showNotification(msg);
           vibrate(50);
           
           const newRoutes = await calculateRoutes(currentLocation, destination, reports);
           if (newRoutes.length > 0) {
               setRoutes(newRoutes);
               setSelectedRouteId(newRoutes[0].id);
               setIsOffRoute(false);
               setTimeout(() => {
                   showNotification("✅ Rota güncellendi");
                   vibrate(50);
               }, 500);
           }
       }, 2000);
       return () => clearTimeout(timer);
    }
  }, [isOffRoute, reports, isNavigating, destination]);

  useEffect(() => {
    const analyze = async () => {
      const route = routes.find(r => r.id === selectedRouteId);
      if (route) {
        setAnalyzing(true);
        setAiAnalysis(null);
        const analysis = await analyzeRouteSafety(route, profile);
        setAiAnalysis(analysis);
        setAnalyzing(false);
      }
    };
    if (selectedRouteId) analyze(); else setAiAnalysis(null);
  }, [selectedRouteId, routes, profile]);

  const checkRouteDeviation = (pos: Coordinate, route: RouteOption) => {
    let minDistance = Infinity;
    for (const segment of route.segments) {
      for (const point of segment.points) {
        const dist = getDistanceMeters(pos.lat, pos.lng, point.lat, point.lng);
        if (dist < minDistance) minDistance = dist;
      }
    }
    setIsOffRoute(minDistance > OFF_ROUTE_THRESHOLD_METERS);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery) return;
    setShowSuggestions(false);
    vibrate(20);
    performSearch(searchQuery);
  };

  const handleSuggestionClick = (suggestion: PlaceSuggestion) => {
    setSearchQuery(suggestion.label);
    setShowSuggestions(false);
    vibrate(20);
    performSearch(suggestion.label, { lat: suggestion.lat, lng: suggestion.lng });
  };

  const performSearch = async (query: string, specificDest?: Coordinate) => {
    setIsSearching(true);
    let newDest = specificDest;
    
    if (!newDest) {
      // Use real geocoding service if no specific dest provided (e.g. enter key pressed)
      const coords = await searchLocation(query);
      if (coords) {
        newDest = coords;
      } else {
        showNotification("Konum bulunamadı. Lütfen tekrar deneyin.");
        setIsSearching(false);
        return;
      }
    }
    
    setDestination(newDest);
    const foundRoutes = await calculateRoutes(currentLocation, newDest, reports);
    setRoutes(foundRoutes);
    
    if (foundRoutes.length > 0) {
        setSelectedRouteId(foundRoutes[0].id);
    } else {
        showNotification("Bu konuma uygun rota bulunamadı.");
    }
    
    setIsSearching(false);
    setIsNavigating(false); 
    setIsSimulating(false);
  };

  const toggleNavigation = () => {
    vibrate(50);
    if (isSimulating) stopSimulation();
    if (isNavigating) {
      const selectedRoute = routes.find(r => r.id === selectedRouteId);
      if (selectedRoute && destination) {
        const historyItem: RouteHistoryItem = {
          id: Date.now().toString(),
          routeName: selectedRoute.name,
          date: new Date().toISOString(),
          duration: selectedRoute.estimatedTime,
          distance: selectedRoute.totalDistance,
          destination: destination,
          accessibilityScore: selectedRoute.accessibilityScore
        };
        const updatedHistory = [historyItem, ...routeHistory];
        setRouteHistory(updatedHistory);
        localStorage.setItem('routeHistory', JSON.stringify(updatedHistory));
      }
      setIsNavigating(false);
    } else {
      if (selectedRouteId) {
        const route = routes.find(r => r.id === selectedRouteId);
        if (route) {
          setRemainingDistance(route.totalDistance);
          setRemainingTime(route.estimatedTime);
        }
      }
      setIsNavigating(true);
    }
  };

  const startSimulation = () => {
      vibrate(30);
      const route = routes.find(r => r.id === selectedRouteId);
      if (!route) return;
      const path = route.segments.map(s => s.points[0]);
      path.push(route.segments[route.segments.length - 1].points[route.segments[route.segments.length - 1].points.length -1]);
      setSimulationPath(path);
      setIsSimulating(true);
      setIsNavigating(false); 
  };

  const stopSimulation = () => {
      vibrate(30);
      setIsSimulating(false);
      setSimulationPath([]);
      setSimulationIndex(0);
      if (simulationIntervalRef.current) clearInterval(simulationIntervalRef.current);
      getUserLocation(); 
  };

  const handleMapClick = (lat: number, lng: number) => {
    vibrate(20);
    setTempReportLocation({ lat, lng });
    setIsReportModalOpen(true);
  };

  const showNotification = (message: string) => {
    setNotification(message);
    setTimeout(() => setNotification(null), 3000);
  };

  const submitReport = (type: IssueType, description: string) => {
    vibrate(30);
    if (tempReportLocation) {
      const newReport: IssueReport = {
        id: Date.now().toString(),
        location: tempReportLocation,
        type,
        description,
        timestamp: Date.now()
      };
      setReports(prev => [...prev, newReport]);
      setIsReportModalOpen(false);
      setIsReportingMode(false);
      setTempReportLocation(null);
      showNotification("Rapor başarıyla kaydedildi");
    }
  };

  const selectedRoute = routes.find(r => r.id === selectedRouteId);
  const getCurrentSimulationSlope = () => {
      if (!selectedRoute || !simulationPath.length) return 0;
      const progress = simulationIndex / simulationPath.length;
      const segmentIndex = Math.floor(progress * selectedRoute.segments.length);
      return selectedRoute.segments[segmentIndex]?.avgSlope || 0;
  };

  return (
    // Use 100dvh for Android dynamic viewports to prevent layout jumps when address bar hides/shows
    <div className="h-[100dvh] w-screen bg-gray-50 flex flex-col overflow-hidden font-sans relative selection:bg-blue-100">
      
      {/* --- Cinematic Virtual Tour Overlay --- */}
      {isSimulating && (
        <div className="absolute inset-0 z-[400] pointer-events-none flex flex-col justify-between animate-fade-in">
           <div className="h-28 bg-gradient-to-b from-black via-black/60 to-transparent flex items-start justify-center pt-8 text-white/90">
              <div className="flex items-center gap-2 px-4 py-1.5 bg-black/40 backdrop-blur-xl rounded-full border border-white/10">
                 <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse shadow-[0_0_15px_red]"></div>
                 <span className="font-mono text-[10px] tracking-[0.2em] font-bold">LIVE TOUR</span>
              </div>
           </div>

           <div className="absolute top-28 right-6 flex flex-col items-end gap-3 opacity-90">
               <div className="flex items-center gap-3 bg-black/50 backdrop-blur-xl px-5 py-3 rounded-2xl border-l-4 border-blue-500 text-white shadow-2xl">
                  <div className="text-right">
                     <div className="text-[9px] text-gray-400 font-bold tracking-widest uppercase">Eğim</div>
                     <div className={`font-mono text-2xl font-bold tracking-tighter ${getCurrentSimulationSlope() > 8 ? 'text-red-400' : 'text-emerald-400'}`}>
                       %{getCurrentSimulationSlope().toFixed(1)}
                     </div>
                  </div>
                  <Mountain size={24} className="text-white/80" strokeWidth={1.5} />
               </div>

               <div className="flex items-center gap-3 bg-black/50 backdrop-blur-xl px-5 py-3 rounded-2xl border-l-4 border-indigo-500 text-white shadow-2xl">
                  <div className="text-right">
                     <div className="text-[9px] text-gray-400 font-bold tracking-widest uppercase">Hız</div>
                     <div className="font-mono text-2xl font-bold tracking-tighter">5.0 <span className="text-xs font-normal text-gray-400">km/s</span></div>
                  </div>
                  <Aperture size={24} className="text-white/80 animate-spin-slow" strokeWidth={1.5} />
               </div>
           </div>

           <div className="h-40 bg-gradient-to-t from-black via-black/70 to-transparent flex flex-col justify-end pb-10 px-8 text-white">
               <div className="flex justify-between items-end">
                  <div className="space-y-1">
                      <h3 className="font-bold text-2xl text-white tracking-tight">{selectedRoute?.name}</h3>
                      <p className="text-xs text-gray-300 font-mono flex items-center gap-2">
                        <Video size={12} />
                        Simülasyon Modu
                      </p>
                  </div>
                  <div className="font-mono text-xs opacity-60">
                    00:{Math.floor(simulationIndex / 3).toString().padStart(2, '0')}
                  </div>
               </div>
           </div>
        </div>
      )}

      {/* --- Navigation Island (Top UI) --- */}
      <div className="absolute top-0 left-0 right-0 z-[500] p-4 pointer-events-none flex justify-center pt-[env(safe-area-inset-top)]">
        <div className="w-full max-w-xl pointer-events-auto space-y-3 mt-2">
          
          {/* Main Top Bar */}
          {!isNavigating && !isSimulating && !isReportingMode && (
            <div className="flex flex-col gap-2 relative">
              {/* Branding for TÜBİTAK */}
              <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-2 bg-white/70 backdrop-blur-md px-3 py-1 rounded-full shadow-sm border border-white/50">
                   <Activity size={14} className="text-blue-600" />
                   <span className="text-[10px] font-extrabold text-blue-800 tracking-tight">
                     TÜBİTAK 2209-A PROJESİ
                   </span>
                </div>
                {usingDefaultLocation && (
                    <span className="text-[10px] font-bold text-orange-700 bg-orange-50/90 backdrop-blur-sm px-2 py-0.5 rounded-md border border-orange-200">
                        DEMO MODU
                    </span>
                )}
              </div>

              <div className="flex gap-3 relative z-20">
                <form onSubmit={handleSearch} className="flex-1 h-14 bg-white/80 backdrop-blur-xl rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.08)] border border-white/60 flex items-center px-2 transition-all hover:shadow-[0_8px_30px_rgb(0,0,0,0.12)] hover:bg-white/95 group">
                  <div className="w-10 h-10 bg-gray-100/50 rounded-full flex items-center justify-center text-gray-500 group-focus-within:bg-blue-600 group-focus-within:text-white transition-all duration-300">
                     {isSearching ? <div className="w-5 h-5 border-2 border-gray-400 border-t-blue-600 rounded-full animate-spin"></div> : <Search size={20} />}
                  </div>
                  <input 
                    type="text" 
                    placeholder="Nereye gitmek istersiniz?" 
                    className="flex-1 bg-transparent outline-none text-gray-800 placeholder-gray-400 font-medium px-3 text-sm"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onFocus={() => {
                        if (suggestions.length > 0) setShowSuggestions(true);
                    }}
                  />
                  {searchQuery && (
                    <button 
                      type="button"
                      onClick={() => { setSearchQuery(''); setSuggestions([]); setShowSuggestions(false); }}
                      className="p-2 text-gray-400 hover:text-gray-600"
                    >
                      <X size={16} />
                    </button>
                  )}
                </form>

                {/* Info Button for Project Details */}
                <button onClick={() => { vibrate(20); setIsInfoOpen(true); }} className="w-14 h-14 bg-white/80 backdrop-blur-xl rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.08)] border border-white/60 flex items-center justify-center text-blue-600 hover:bg-white transition-all active:scale-95">
                  <Info size={24} strokeWidth={2} />
                </button>
                
                {/* Install PWA Button - Only Visible if NOT installed */}
                {!isStandalone && (
                  <button 
                    onClick={handleInstallClick} 
                    className={`w-14 h-14 bg-gradient-to-tr from-blue-600 to-indigo-600 backdrop-blur-xl rounded-full shadow-[0_8px_20px_rgb(37,99,235,0.3)] border border-white/20 flex items-center justify-center text-white hover:scale-105 transition-all active:scale-95 ${!installPrompt ? 'opacity-90 saturate-50' : 'animate-pulse'}`}
                    aria-label="Cihaza Yükle"
                  >
                    <Download size={22} strokeWidth={2.5} />
                  </button>
                )}
                
                <button onClick={() => { vibrate(20); setIsSettingsOpen(true); }} className="w-14 h-14 bg-white/80 backdrop-blur-xl rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.08)] border border-white/60 flex items-center justify-center text-gray-600 hover:text-blue-600 hover:bg-white transition-all active:scale-95">
                  <Settings2 size={24} strokeWidth={2} />
                </button>
              </div>

              {/* Autocomplete Suggestions List */}
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute top-[100%] left-0 right-0 mt-2 bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/50 overflow-hidden z-10 animate-slide-down origin-top">
                   <div className="max-h-[300px] overflow-y-auto">
                      {suggestions.map((suggestion, idx) => (
                        <button
                          key={idx}
                          onClick={() => handleSuggestionClick(suggestion)}
                          className="w-full text-left px-4 py-3 hover:bg-blue-50 transition-colors flex items-center gap-3 border-b border-gray-100 last:border-0 group"
                        >
                           <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 group-hover:bg-blue-100 group-hover:text-blue-600 transition-colors">
                              <MapPin size={16} />
                           </div>
                           <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-800 truncate">{suggestion.label.split(',')[0]}</p>
                              <p className="text-xs text-gray-500 truncate opacity-70">{suggestion.label.split(',').slice(1).join(',')}</p>
                           </div>
                           <ChevronUp size={16} className="rotate-90 text-gray-300 group-hover:text-blue-400" />
                        </button>
                      ))}
                   </div>
                   <div className="bg-gray-50 px-4 py-2 text-[10px] text-gray-400 text-center font-medium border-t border-gray-100">
                      OpenStreetMap ile güçlendirilmiştir
                   </div>
                </div>
              )}
            </div>
          )}
          
          {/* Active Nav Island - Persistent Display */}
          {(isNavigating) && (
            <div className="bg-gray-900/90 backdrop-blur-2xl text-white p-5 rounded-[2.5rem] shadow-2xl animate-slide-down flex justify-between items-center border border-white/10 ring-1 ring-white/5">
               <div className="flex flex-col">
                  <div className="flex items-center gap-2 mb-1 text-gray-400">
                    <Navigation size={14} className="text-blue-400 fill-current" />
                    <span className="text-[10px] font-bold uppercase tracking-widest">Navigasyon</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-black tracking-tighter tabular-nums">{remainingDistance < 1000 ? remainingDistance : (remainingDistance/1000).toFixed(1)}</span>
                    <span className="text-xl text-gray-400 font-medium">{remainingDistance < 1000 ? 'm' : 'km'}</span>
                  </div>
               </div>
               <div className="h-10 w-px bg-white/10 mx-4"></div>
               <div className="flex flex-col items-end">
                  <div className="text-2xl font-bold tabular-nums">{remainingTime} <span className="text-sm font-medium text-gray-400">dk</span></div>
                  <div className="text-xs text-gray-400 max-w-[120px] truncate">{selectedRoute?.name}</div>
               </div>
            </div>
          )}

           {/* Reporting Mode Banner */}
           {isReportingMode && (
            <div className="bg-gradient-to-r from-red-600 to-orange-600 text-white p-4 rounded-[2rem] shadow-2xl animate-slide-down flex justify-between items-center">
               <div className="flex items-center gap-4">
                 <div className="bg-white/20 p-2.5 rounded-full backdrop-blur-sm">
                    <AlertTriangle size={24} className="animate-pulse" />
                 </div>
                 <div>
                    <h2 className="font-bold text-base tracking-tight">Rapor Modu</h2>
                    <p className="text-red-100 text-xs opacity-90 font-medium">Sorunlu noktaya haritada dokunun</p>
                 </div>
               </div>
               <button onClick={() => { vibrate(20); setIsReportingMode(false); }} className="bg-white/20 p-2 rounded-full hover:bg-white/30 transition-colors backdrop-blur-sm">
                 <X size={20} />
               </button>
            </div>
          )}

          {/* Warnings */}
          {isNavigating && isOffRoute && (
            <div className="bg-red-500 text-white px-6 py-4 rounded-[2rem] shadow-xl animate-bounce flex items-center justify-center gap-3">
               <AlertTriangle size={24} fill="white" className="text-red-500" />
               <span className="font-bold tracking-wide">Rota dışındasınız!</span>
            </div>
          )}
        </div>
      </div>

      {/* Toast */}
      {notification && (
        <div className="absolute top-32 left-1/2 transform -translate-x-1/2 z-[2000] bg-gray-900/80 backdrop-blur-xl text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 animate-fade-in border border-white/10 w-max max-w-[90vw]">
          <Zap size={18} className="text-yellow-400 fill-yellow-400 shrink-0" />
          <span className="font-medium text-sm text-center">{notification}</span>
        </div>
      )}

      {/* Map */}
      <div className="flex-1 relative z-0">
        <MapComponent 
          center={currentLocation} 
          destination={destination}
          routes={routes}
          selectedRouteId={selectedRouteId}
          onRouteSelect={(id) => { vibrate(10); setSelectedRouteId(id); }}
          isNavigating={isNavigating}
          isSimulating={isSimulating}
          isReportingMode={isReportingMode}
          onMapClick={handleMapClick}
          reports={reports}
        />
      </div>

      {/* --- Bottom Sheet --- */}
      {selectedRoute && !isReportingMode && (
        <div className={`absolute bottom-0 left-0 right-0 z-[500] bg-white/90 backdrop-blur-2xl rounded-t-[2.5rem] shadow-[0_-10px_50px_rgba(0,0,0,0.1)] transition-transform duration-500 ease-out flex flex-col border-t border-white/50 ${isNavigating || isSimulating ? 'max-h-[30vh]' : 'max-h-[70vh]'}`}>
          
          <div className="w-full flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing">
            <div className="w-12 h-1.5 bg-gray-300 rounded-full"></div>
          </div>

          <div className="px-6 pb-12 pt-2 overflow-y-auto scrollbar-hide overscroll-contain">
            
            {!isNavigating && !isSimulating && (
              <>
                {/* Horizontal Route Selector */}
                <div className="flex items-center gap-4 mb-6 overflow-x-auto pb-4 -mx-6 px-6 scrollbar-hide snap-x pt-2">
                  {routes.length > 1 && (
                    <button onClick={() => { vibrate(20); setIsComparisonOpen(true); }} className="snap-start flex-shrink-0 w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center text-gray-500 hover:bg-blue-50 hover:text-blue-600 transition-colors border border-gray-100 shadow-sm">
                      <Menu size={24} />
                    </button>
                  )}
                  {routes.map(route => {
                     const isSelected = selectedRouteId === route.id;
                     return (
                      <button
                        key={route.id}
                        onClick={() => { vibrate(10); setSelectedRouteId(route.id); }}
                        className={`snap-start flex-shrink-0 p-4 rounded-3xl transition-all duration-300 flex flex-col items-start min-w-[160px] border relative overflow-hidden group ${
                          isSelected 
                            ? 'bg-blue-600 text-white shadow-xl shadow-blue-200 border-transparent scale-[1.02]' 
                            : 'bg-white text-gray-600 border-gray-100 hover:border-gray-200 shadow-sm'
                        }`}
                      >
                        {isSelected && <div className="absolute top-0 right-0 p-3 opacity-20"><Navigation size={64} className="translate-x-2 -translate-y-2"/></div>}
                        <span className={`text-[10px] font-bold uppercase tracking-wider mb-3 px-2 py-1 rounded-lg ${isSelected ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500'}`}>
                          {route.type === 'fast' ? 'En Hızlı' : route.type === 'flat' ? 'En Düz' : 'Dengeli'}
                        </span>
                        <div className="font-black text-3xl tracking-tight">{route.estimatedTime} <span className="text-lg font-medium opacity-80">dk</span></div>
                        <div className={`text-xs mt-1 font-medium ${isSelected ? 'text-blue-100' : 'text-gray-400'}`}>{(route.totalDistance / 1000).toFixed(1)} km</div>
                      </button>
                    )
                  })}
                </div>

                {/* Dashboard Grid */}
                <div className="space-y-5">
                  <div className="grid grid-cols-4 gap-3">
                    {/* Distance */}
                    <div className="col-span-2 bg-white/60 p-4 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-center">
                       <div className="flex items-center gap-2 text-gray-400 mb-1">
                          <Ruler size={16} />
                          <span className="text-[10px] font-bold uppercase tracking-wider">Mesafe</span>
                       </div>
                       <div className="text-2xl font-black text-gray-800">{(selectedRoute.totalDistance / 1000).toFixed(1)} <span className="text-sm font-medium text-gray-400">km</span></div>
                    </div>
                    {/* Slope */}
                    <div className={`col-span-2 p-4 rounded-3xl border shadow-sm flex flex-col justify-center ${selectedRoute.maxSlope > profile.maxSlopeTolerance ? 'bg-red-50/50 border-red-100' : 'bg-emerald-50/50 border-emerald-100'}`}>
                       <div className={`flex items-center gap-2 mb-1 ${selectedRoute.maxSlope > profile.maxSlopeTolerance ? 'text-red-500' : 'text-emerald-600'}`}>
                          <Mountain size={16} />
                          <span className="text-[10px] font-bold uppercase tracking-wider">Eğim</span>
                       </div>
                       <div className={`text-2xl font-black ${selectedRoute.maxSlope > profile.maxSlopeTolerance ? 'text-red-700' : 'text-emerald-700'}`}>%{selectedRoute.maxSlope}</div>
                    </div>
                  </div>

                  {/* Accessibility Score */}
                  <div className="bg-gradient-to-br from-gray-50 to-white p-6 rounded-[2rem] relative overflow-hidden border border-gray-100 shadow-sm">
                    <div className="flex justify-between items-center mb-4 relative z-10">
                      <div>
                         <div className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">Erişilebilirlik Puanı</div>
                         <div className={`text-5xl font-black tracking-tighter ${selectedRoute.accessibilityScore > 80 ? 'text-green-600' : selectedRoute.accessibilityScore > 50 ? 'text-yellow-600' : 'text-red-600'}`}>
                            {selectedRoute.accessibilityScore}
                         </div>
                      </div>
                      <div className={`w-14 h-14 rounded-full flex items-center justify-center shadow-inner ${selectedRoute.accessibilityScore > 80 ? 'bg-green-100 text-green-600' : 'bg-yellow-100 text-yellow-600'}`}>
                         <Sparkles size={28} className="fill-current" />
                      </div>
                    </div>
                    <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                       <div 
                         className={`h-full rounded-full transition-all duration-1000 ease-out shadow-sm ${selectedRoute.accessibilityScore > 80 ? 'bg-green-500' : 'bg-yellow-500'}`}
                         style={{ width: `${selectedRoute.accessibilityScore}%` }}
                       ></div>
                    </div>
                  </div>

                  {/* Uphill/Downhill Stats */}
                  <div className="grid grid-cols-2 gap-3">
                     <div className="bg-red-50/30 p-4 rounded-3xl flex items-center gap-3 border border-red-50">
                        <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center text-red-600 shadow-sm"><ArrowUpRight size={20} strokeWidth={2.5}/></div>
                        <div>
                           <div className="text-xl font-bold text-gray-800">{selectedRoute.steepUphillCount}</div>
                           <div className="text-[10px] text-gray-500 uppercase font-bold tracking-tight">Dik Çıkış</div>
                        </div>
                     </div>
                     <div className="bg-orange-50/30 p-4 rounded-3xl flex items-center gap-3 border border-orange-50">
                        <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center text-orange-600 shadow-sm"><ArrowDownRight size={20} strokeWidth={2.5}/></div>
                        <div>
                           <div className="text-xl font-bold text-gray-800">{selectedRoute.steepDownhillCount}</div>
                           <div className="text-[10px] text-gray-500 uppercase font-bold tracking-tight">Dik İniş</div>
                        </div>
                     </div>
                  </div>

                  {/* AI Card */}
                  <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 to-violet-700 p-6 text-white shadow-xl shadow-indigo-200">
                    <div className="absolute top-0 right-0 p-4 opacity-10 rotate-12">
                      <Sparkles size={80} />
                    </div>
                    <div className="relative z-10">
                      <div className="flex items-center gap-2 mb-3">
                        <div className="bg-white/20 p-1.5 rounded-lg backdrop-blur-sm">
                          <Sparkles size={14} className="text-white fill-current" />
                        </div>
                        <span className="text-xs font-bold uppercase tracking-widest text-indigo-100">Yapay Zeka Analizi</span>
                      </div>
                      
                      {analyzing ? (
                        <div className="flex items-center gap-3 py-2">
                           <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                           <span className="text-sm font-medium opacity-90">Rota güvenliği analiz ediliyor...</span>
                        </div>
                      ) : aiAnalysis ? (
                        <p className="text-sm font-medium leading-relaxed opacity-95">
                          {aiAnalysis}
                        </p>
                      ) : (
                        <p className="text-sm opacity-80">Analiz için rota seçin.</p>
                      )}
                    </div>
                  </div>

                  {/* Elevation Chart */}
                  <div className="pt-2 pb-4">
                    <ElevationChart route={selectedRoute} />
                  </div>
              </div>
            </>
            )}

            {/* Navigation Controls */}
            <div className="pt-4 pb-8">
              {isNavigating || isSimulating ? (
                 <button
                    onClick={isSimulating ? stopSimulation : toggleNavigation}
                    className="w-full bg-red-500 hover:bg-red-600 text-white py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 shadow-lg shadow-red-200 transition-all active:scale-95"
                  >
                    <StopCircle size={24} />
                    {isSimulating ? 'Simülasyonu Bitir' : 'Navigasyonu Bitir'}
                 </button>
              ) : (
                <div className="flex gap-3">
                  <button
                    onClick={startSimulation}
                    className="flex-1 bg-white border-2 border-blue-100 hover:border-blue-200 text-blue-600 py-4 rounded-2xl font-bold flex items-center justify-center gap-2 transition-all active:scale-95"
                  >
                    <Video size={20} />
                    Önizle
                  </button>
                  <button
                    onClick={toggleNavigation}
                    className="flex-[2] bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 shadow-xl shadow-blue-200 transition-all active:scale-95"
                  >
                    <Navigation size={24} />
                    Başlat
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <SettingsModal 
        isOpen={isSettingsOpen} 
        onClose={() => setIsSettingsOpen(false)} 
        profile={profile} 
        setProfile={setProfile} 
      />

      <ReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        onSubmit={submitReport}
      />

      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        history={routeHistory}
        onClear={() => {
          setRouteHistory([]);
          localStorage.removeItem('routeHistory');
        }}
        onSelect={(item) => {
           setDestination(item.destination);
           performSearch(item.routeName, item.destination);
        }}
      />

      <RouteComparisonModal
        isOpen={isComparisonOpen}
        onClose={() => setIsComparisonOpen(false)}
        routes={routes}
        onSelect={(id) => setSelectedRouteId(id)}
      />

      <ProjectInfoModal
        isOpen={isInfoOpen}
        onClose={() => setIsInfoOpen(false)}
      />

      <ChatAssistant userLocation={currentLocation} />

    </div>
  );
};

export default App;