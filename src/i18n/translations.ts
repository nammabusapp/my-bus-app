import { AppLang, BusIncidentStatus } from '../types';

export interface Translations {
  appName: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  busTiming: string;
  busTimingDesc: string;
  trackBus: string;
  trackBusDesc: string;
  liveMap: string;
  routesCount: string;
  liveNow: string;
  nextDepartures: string;
  featuredCorridors: string;
  viewFullTimetable: string;
  operationsLink: string;
  back: string;
  riderApp: string;
  yourLocationLabel: string;
  yourLocationPlaceholder: string;
  destinationLabel: string;
  destinationPlaceholder: string;
  useGps: string;
  locating: string;
  busNo: string;
  departureTime: string;
  arrivalTime: string;
  route: string;
  stopsVia: string;
  frequency: string;
  status: string;
  all: string;
  onTime: string;
  delayed: string;
  scheduled: string;
  clickRowHint: string;
  trackRouteLabel: string;
  trackRoutePlaceholder: string;
  myGps: string;
  liveBuses: string;
  active: string;
  noLiveBuses: string;
  noLiveBusesSub: string;
  operationsTitle: string;
  driverTab: string;
  adminTab: string;
  driverDispatch: string;
  driverSignIn: string;
  registerDriver: string;
  signIn: string;
  newDriver: string;
  driverId: string;
  driverName: string;
  assignedBusNo: string;
  pin: string;
  continueToLocation: string;
  createDriverAccount: string;
  locationPermissionTitle: string;
  locationPermissionDesc: string;
  allowLocationAccess: string;
  signOut: string;
  tripAndRoute: string;
  startingPoint: string;
  endingPoint: string;
  routePlaces: string;
  addPlace: string;
  enterHint: string;
  startSharing: string;
  stopSharing: string;
  sharingLive: string;
  standby: string;
  updateBusStatus: string;
  broadcastStatus: string;
  statusNotePlaceholder: string;
  kannadaTyping: string;
  adminSignInTitle: string;
  adminHubTitle: string;
  numberOfUsers: string;
  manageBusTimings: string;
  addBusTiming: string;
  liveBusesMonitor: string;
  needLocationForDest: string;
  detectMyLocation: string;
  installApp: string;
  installOnIos: string;
  iosInstallTitle: string;
  iosInstallStep1: string;
  iosInstallStep2: string;
  browserInstallTitle: string;
  browserInstallStep1: string;
  browserInstallStep2: string;
  inAppBrowserHint: string;
  directInstallUnavailableHint: string;
  copyAppLink: string;
  linkCopied: string;
  installNowBtn: string;
  scanToInstallQr: string;
  downloadQrBtn: string;
  close: string;
  offlineMessage: string;
  drivingLicenseNumber: string;
  drivingLicensePhoto: string;
  uploadLicenseHint: string;
  newDriverRegistrations: string;
  registeredDrivers: string;
  approveDriver: string;
  rejectDriver: string;
  deleteDriver: string;
  viewLicense: string;
  approved: string;
  pending: string;
  rejected: string;
  trackBusBtn: string;
  trackingActiveBtn: string;
  selectBusToTrackHint: string;
  stopAlertTitle: string;
  stopAlertDesc: string;
  selectStopLabel: string;
  currentPinStop: string;
  alertRadiusLabel: string;
  enableStopAlert: string;
  disableStopAlert: string;
  alertArmedStatus: string;
  resolvingStop: string;
  stopGeocodeFailed: string;
  permissionDeniedHint: string;
  approachingAlertPrefix: string;
  showingTopBusesHint: string;
  arrivingAtStopCol: string;
  enterStopForTime: string;
  liveScheduleBadge: string;
  driverScheduleTitle: string;
  reachingTime: string;
  saveScheduleBtn: string;
  scheduleSavedMsg: string;
  tripDurationLabel: string;
  performanceOverview: string;
  performanceOverviewDesc: string;
  activeLiveRestoredBanner: string;
  resumeGpsBtn: string;
  gpsResumedBanner: string;
  completedToursTitle: string;
  completedToursHint: string;
  noCompletedTours: string;
  tourLoadedMsg: string;
  completedTimesLabel: string;
  mobileNumber: string;
  totalRegisteredDriversAll: string;
  searchBtn: string;
  clearBtn: string;
  searchDriverPlaceholder: string;
  searchBusPlaceholder: string;
  searchBusTimingPlaceholder: string;
  stoppedAlertDetailsTitle: string;
  stoppedForMinutesLabel: string;
  currentLocationLabel: string;
  viewOnLiveMap: string;
  gpsAccuracyLabel: string;
  lowNetworkNotice: string;
  trackRouteBtn: string;
  selectRouteToTrackHint: string;
  endPointLabel: string;
  callDriverBtn: string;
  stoppedByAdminTitle: string;
  backToAllDrivers: string;
  allDriversDirectoryDesc: string;
  viewDriverMetrics: string;
  dailyLoginsLabel: string;
  kmDrivenLabel: string;
  waitingTimeLabel: string;
  punctualityLabel: string;
  over5MinStopsLabel: string;
  delayedCountLabel: string;
  puncturedCountLabel: string;
  accidentsCountLabel: string;
  driverPhoto: string;
  uploadDriverPhotoHint: string;
  uploadLicenseChoiceHint: string;
  photoSourcePromptTitle: string;
  photoSourcePromptDesc: string;
  uploadExistingFile: string;
  captureMobileCamera: string;
  capturePhotoBtn: string;
  viewProfileBtn: string;
  driverProfileTitle: string;
  editProfileBtn: string;
  saveProfileBtn: string;
  cancelBtn: string;
  profileSavedMsg: string;
  notificationsBtn: string;
  notificationsTitle: string;
  noNotificationsText: string;
  markAllReadBtn: string;
  clearAllBtn: string;
  updatedFieldsLabel: string;
  driverNotificationsTitle: string;
  noDriverNotificationsText: string;
  manualLocationBtn: string;
  manualLocationModalTitle: string;
  manualLocationModalDesc: string;
  manualLocationPlaceholder: string;
  setLocationBtn: string;
  quickStopsLabel: string;
  manualLocationNotFound: string;
  tapMapToSetLocationHint: string;
  completedTripsTab: string;
  availableTripsTab: string;
  startTourBtn: string;
  availableTripsHint: string;
  noAvailableTrips: string;
  noMatchingAvailableTrips: string;
  searchTripsPlaceholder: string;
  incidentLabels: Record<BusIncidentStatus, string>;
}

export const TRANSLATIONS: Record<AppLang, Translations> = {
  en: {
    appName: 'My Bus',
    tagline: 'Smart City Transit Network',
    heroTitle: 'Every city bus schedule and live arrival, synchronized',
    heroSubtitle:
      'Look up buses passing through your location toward your destination, or track live buses on OpenStreetMap with ETA, direction, and real-time service alerts.',
    busTiming: 'Bus Timing',
    busTimingDesc:
      'Find buses passing through your stop toward your destination.',
    trackBus: 'Track Bus',
    trackBusDesc:
      'Live GPS map with ETA, compass heading, and status alerts.',
    liveMap: 'Live Map',
    routesCount: 'routes',
    liveNow: 'live now',
    nextDepartures: 'Next Scheduled Departures',
    featuredCorridors: 'Featured Transit Corridors',
    viewFullTimetable: 'View full timetable',
    operationsLink: 'Driver & Admin Portal',
    back: 'Back',
    riderApp: 'Rider App',
    yourLocationLabel: 'Your Location / Boarding Stop',
    yourLocationPlaceholder: 'Enter your boarding stop...',
    destinationLabel:
      'Destination (Shows only buses passing through your location)',
    destinationPlaceholder: 'Search destination stop...',
    useGps: 'Use GPS',
    locating: 'Locating...',
    busNo: 'Bus No.',
    departureTime: 'Departure Time',
    arrivalTime: 'Arrival Time',
    route: 'Route',
    stopsVia: 'Stops / Via',
    frequency: 'Frequency',
    status: 'Status',
    all: 'All',
    onTime: 'On Time',
    delayed: 'Delayed',
    scheduled: 'Scheduled',
    clickRowHint: 'Click any row to inspect stop timeline',
    trackRouteLabel: 'Search bus by route, stop, or Bus No.',
    trackRoutePlaceholder: 'Search route, stop, or Bus No...',
    myGps: 'My GPS',
    liveBuses: 'Live Buses',
    active: 'active',
    noLiveBuses: 'No buses are currently sharing live location',
    noLiveBusesSub:
      'As soon as a driver starts sharing their trip from the Operations Portal, the bus marker, compass direction, and ETA will appear here.',
    operationsTitle: 'My Bus Operations',
    driverTab: 'Driver',
    adminTab: 'Admin',
    driverDispatch: 'Driver Dispatch',
    driverSignIn: 'Driver Sign In',
    registerDriver: 'Register Driver',
    signIn: 'Sign In',
    newDriver: 'New Driver',
    driverId: 'Driver ID',
    driverName: 'Driver Name',
    assignedBusNo: 'Assigned Bus No.',
    pin: 'PIN',
    continueToLocation: 'Continue to Location Permission',
    createDriverAccount: 'Create Driver Account',
    locationPermissionTitle: 'Location Permission Required',
    locationPermissionDesc:
      'Allow continuous GPS access so passengers and fleet admins can track your bus in real time.',
    allowLocationAccess: 'Allow Location Access',
    signOut: 'Sign Out',
    tripAndRoute: 'Trip & Route Setup',
    startingPoint: 'Starting Point',
    endingPoint: 'Ending Point',
    routePlaces: 'Route Places (Type a place & press Enter to save and add next)',
    addPlace: 'Add Place',
    enterHint: 'Press Enter to save & add next block',
    startSharing: 'Start Sharing',
    stopSharing: 'Stop Sharing',
    sharingLive: 'Sharing Live...',
    standby: 'Standby',
    updateBusStatus: 'Update Bus Status / Incident',
    broadcastStatus: 'Broadcast Status Update',
    statusNotePlaceholder: 'Optional status note...',
    kannadaTyping: 'ಕನ್ನಡ Typing',
    adminSignInTitle: 'Admin Console Sign In',
    adminHubTitle: 'Admin Operations Hub',
    numberOfUsers: 'Number of Users',
    manageBusTimings: 'Manage Bus Timings',
    addBusTiming: 'Add Bus Timing',
    liveBusesMonitor: 'Live Buses Monitor',
    needLocationForDest:
      'Enter or detect Your Location to filter buses passing through your stop',
    detectMyLocation: 'Detect My Location',
    installApp: 'Install App',
    installOnIos: 'Install App',
    iosInstallTitle: 'Install My Bus on iPhone / iPad',
    iosInstallStep1: 'Tap the Share button in the Safari toolbar.',
    iosInstallStep2: 'Scroll down and tap Add to Home Screen.',
    browserInstallTitle: 'Install My Bus on Your Device',
    browserInstallStep1: 'Open the browser menu (⋮) in the top corner.',
    browserInstallStep2: 'Tap "Install app" or "Add to Home screen" to install.',
    inAppBrowserHint:
      'If you opened this link inside WhatsApp, Gmail, or another in-app browser, copy the link and open it in Chrome (Android) or Safari (iPhone).',
    directInstallUnavailableHint:
      'Your browser did not enable automatic one-tap install in this tab (this happens if My Bus is already installed, in Incognito/in-app view, on iOS Safari, or if an earlier install popup was dismissed). You can install from the browser menu:',
    copyAppLink: 'Copy App Link',
    linkCopied: 'Link Copied!',
    installNowBtn: 'Install App Now',
    scanToInstallQr: 'Scan QR on mobile to open & install directly',
    downloadQrBtn: 'Download QR',
    close: 'Close',
    offlineMessage: 'Offline Mode — Showing cached bus schedules.',
    drivingLicenseNumber: 'Driving Licence Number',
    drivingLicensePhoto: 'Driving Licence Photo',
    uploadLicenseHint: 'Upload a clear photo of your driving licence (JPG, PNG, or WebP)',
    newDriverRegistrations: 'New Driver Registration',
    registeredDrivers: 'Registered Drivers',
    approveDriver: 'Approve',
    rejectDriver: 'Reject',
    deleteDriver: 'Delete',
    viewLicense: 'View Licence',
    approved: 'Approved',
    pending: 'Pending',
    rejected: 'Rejected',
    trackBusBtn: 'Track Bus',
    trackingActiveBtn: 'Tracking',
    selectBusToTrackHint:
      'Click "Track Bus" next to any bus in the list to show its live location on the map.',
    stopAlertTitle: 'Stop Arrival Alert',
    stopAlertDesc:
      'Receive a push notification when this bus gets close to your boarding stop.',
    selectStopLabel: 'Target Stop',
    currentPinStop: 'My Map / GPS Pin',
    alertRadiusLabel: 'Alert Distance',
    enableStopAlert: 'Notify When Approaching',
    disableStopAlert: 'Disable Alert',
    alertArmedStatus: 'Alert active',
    resolvingStop: 'Locating stop...',
    stopGeocodeFailed:
      'Could not find exact map coordinates for that stop name. Tap the map to set your pin and select "My Map / GPS Pin".',
    permissionDeniedHint:
      'Browser notifications are blocked — you will still see an instant in-app alert banner here.',
    approachingAlertPrefix: 'Approaching',
    showingTopBusesHint: 'Showing 3 buses · Search above to find a specific bus',
    arrivingAtStopCol: 'Arriving at Your Location',
    enterStopForTime: 'Enter stop above',
    liveScheduleBadge: 'Live timing',
    driverScheduleTitle: 'Departure & Reaching Time',
    reachingTime: 'Reaching Time',
    saveScheduleBtn: 'Save Schedule Times',
    scheduleSavedMsg: 'Trip departure and reaching times updated.',
    tripDurationLabel: 'Scheduled trip',
    performanceOverview: 'Performance Overview',
    performanceOverviewDesc:
      'Driver punctuality trends and on-time metrics over the last 30 days.',
    activeLiveRestoredBanner:
      'Your live bus location is still broadcasting to riders. You can stop sharing anytime below.',
    resumeGpsBtn: 'Resume Live GPS',
    gpsResumedBanner: 'Live GPS tracking resumed on this device.',
    completedToursTitle: 'Completed Tours',
    completedToursHint:
      'Tap any completed tour to auto-fill your route, stops, and schedule times.',
    noCompletedTours:
      'No completed tours yet. When you finish a trip and stop sharing, your tour will be saved here.',
    tourLoadedMsg: 'Tour details filled automatically. Ready to start sharing.',
    completedTimesLabel: 'completed',
    mobileNumber: 'Mobile Number',
    totalRegisteredDriversAll: 'Total Drivers Registered (All)',
    searchBtn: 'Search',
    clearBtn: 'Clear',
    searchDriverPlaceholder: 'Search by Driver ID, name, mobile, or Bus No...',
    searchBusPlaceholder: 'Search by Bus No., driver, or route...',
    searchBusTimingPlaceholder: 'Search by Bus No., route, or stop...',
    stoppedAlertDetailsTitle: 'Stopped Bus Details',
    stoppedForMinutesLabel: 'Stopped Duration',
    currentLocationLabel: 'Current Location',
    viewOnLiveMap: 'View on Live Map',
    gpsAccuracyLabel: 'GPS Accuracy',
    lowNetworkNotice: 'Low network — queuing & preserving recorded speed',
    trackRouteBtn: 'Track Route',
    selectRouteToTrackHint:
      'Click "Track Route" in front of any bus to show its live location, bus route, and End Point on the map.',
    endPointLabel: 'End Point',
    callDriverBtn: 'Call Driver',
    stoppedByAdminTitle: 'Stopped by Administrator',
    backToAllDrivers: 'All Drivers',
    allDriversDirectoryDesc:
      'Select any driver below to inspect logins, distance driven, waiting time, punctuality, stops over 5 min, and incident counts.',
    viewDriverMetrics: 'View Performance',
    dailyLoginsLabel: 'Daily Logins',
    kmDrivenLabel: 'KM Driven',
    waitingTimeLabel: 'Waiting Time',
    punctualityLabel: 'Punctuality',
    over5MinStopsLabel: 'Waited > 5 Min',
    delayedCountLabel: 'Delayed',
    puncturedCountLabel: 'Punctured',
    accidentsCountLabel: 'Accidents',
    driverPhoto: 'Driver Photo',
    uploadDriverPhotoHint: 'Add driver photo (Existing file or Camera)',
    uploadLicenseChoiceHint: 'Add driving licence photo (Existing file or Camera)',
    photoSourcePromptTitle: 'Select Photo Source',
    photoSourcePromptDesc:
      'Would you like to upload a photo from your existing files or capture a new photo through your mobile camera?',
    uploadExistingFile: 'Upload Existing File',
    captureMobileCamera: 'Capture via Camera',
    capturePhotoBtn: 'Capture Photo',
    viewProfileBtn: 'View Profile',
    driverProfileTitle: 'Driver Profile',
    editProfileBtn: 'Edit',
    saveProfileBtn: 'Save Changes',
    cancelBtn: 'Cancel',
    profileSavedMsg: 'Profile updated successfully and notified to Admin.',
    notificationsBtn: 'Notifications',
    notificationsTitle: 'Driver Profile Notifications',
    noNotificationsText: 'No profile update notifications from drivers yet.',
    markAllReadBtn: 'Mark All Read',
    clearAllBtn: 'Clear All',
    updatedFieldsLabel: 'Updated Details',
    driverNotificationsTitle: 'Driver Notifications',
    noDriverNotificationsText: 'No notifications from Admin yet.',
    manualLocationBtn: 'Manual Location',
    manualLocationModalTitle: 'Set Your Location Manually',
    manualLocationModalDesc:
      'Enter your boarding stop, area, or landmark (or tap a bus stop below) to calculate live road distance and ETA.',
    manualLocationPlaceholder: 'e.g., B C Road, State Bank, Kankanadi...',
    setLocationBtn: 'Set Location',
    quickStopsLabel: 'Quick Select Route Stops',
    manualLocationNotFound:
      'Could not find that place on the map. Try adding city/district name or click directly on the map.',
    tapMapToSetLocationHint: 'Tap anywhere on the map to set your location',
    completedTripsTab: 'Completed Trips',
    availableTripsTab: 'Available Trips',
    startTourBtn: 'Start Tour',
    availableTripsHint:
      'Choose any Admin-scheduled bus timing below and click Start Tour to auto-fill all route details.',
    noAvailableTrips: 'No bus timings added by Admin yet.',
    noMatchingAvailableTrips: 'No bus timings match your search.',
    searchTripsPlaceholder: 'Search by Bus No., route, or stop...',
    incidentLabels: {
      Normal: 'Normal',
      Delayed: 'Delayed',
      Punctured: 'Punctured',
      Breakdown: 'Breakdown',
      Accident: 'Accident',
      'Road Block': 'Road Block',
    },
  },
  kn: {
    appName: 'ಮೈ ಬಸ್ (My Bus)',
    tagline: 'ಸ್ಮಾರ್ಟ್ ಸಿಟಿ ಸಾರಿಗೆ ಜಾಲ',
    heroTitle: 'ನಗರದ ಪ್ರತಿ ಬಸ್ ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ನೇರ ಆಗಮನ, ಒಂದೇ ಕಡೆ',
    heroSubtitle:
      'ನಿಮ್ಮ ಸ್ಥಳದಿಂದ ಗಮ್ಯಸ್ಥಾನಕ್ಕೆ ಹೋಗುವ ಬಸ್‌ಗಳ ಸಮಯವನ್ನು ಹುಡುಕಿ ಅಥವಾ ಓಪನ್‌ಸ್ಟ್ರೀಟ್‌ಮ್ಯಾಪ್‌ನಲ್ಲಿ ಬಸ್ ಸ್ಥಳ, ದಿಕ್ಕು ಮತ್ತು ಆಗಮನದ ಸಮಯವನ್ನು (ETA) ನೇರವಾಗಿ ನೋಡಿ.',
    busTiming: 'ಬಸ್ ಸಮಯ',
    busTimingDesc:
      'ನಿಮ್ಮ ನಿಲ್ದಾಣದ ಮೂಲಕ ಗಮ್ಯಸ್ಥಾನಕ್ಕೆ ಹೋಗುವ ಬಸ್‌ಗಳನ್ನು ಹುಡುಕಿ.',
    trackBus: 'ಬಸ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ',
    trackBusDesc: 'ನೇರ GPS ನಕ್ಷೆ, ETA, ದಿಕ್ಕು ಮತ್ತು ಬಸ್ ಸ್ಥಿತಿ ಮಾಹಿತಿ.',
    liveMap: 'ನೇರ ನಕ್ಷೆ',
    routesCount: 'ಮಾರ್ಗಗಳು',
    liveNow: 'ಸಕ್ರಿಯ ಬಸ್‌ಗಳು',
    nextDepartures: 'ಮುಂದಿನ ನಿಗದಿತ ಬಸ್‌ಗಳು',
    featuredCorridors: 'ಪ್ರಮುಖ ಬಸ್ ಮಾರ್ಗಗಳು',
    viewFullTimetable: 'ಸಂಪೂರ್ಣ ವೇಳಾಪಟ್ಟಿ ನೋಡಿ',
    operationsLink: 'ಚಾಲಕ ಮತ್ತು ಅಡ್ಮಿನ್ ಪೋರ್ಟಲ್',
    back: 'ಹಿಂದೆ',
    riderApp: 'ಪ್ರಯಾಣಿಕರ ಆ್ಯಪ್',
    yourLocationLabel: 'ನಿಮ್ಮ ಸ್ಥಳ / ಹತ್ತುವ ನಿಲ್ದಾಣ',
    yourLocationPlaceholder: 'ನಿಮ್ಮ ಹತ್ತುವ ನಿಲ್ದಾಣವನ್ನು ನಮೂದಿಸಿ...',
    destinationLabel:
      'ಗಮ್ಯಸ್ಥಾನ (ನಿಮ್ಮ ಸ್ಥಳದ ಮೂಲಕ ಹಾದುಹೋಗುವ ಬಸ್‌ಗಳು ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ)',
    destinationPlaceholder: 'ಗಮ್ಯಸ್ಥಾನವನ್ನು ಹುಡುಕಿ...',
    useGps: 'GPS ಬಳಸಿ',
    locating: 'ಸ್ಥಳ ಹುಡುಕುತ್ತಿದೆ...',
    busNo: 'ಬಸ್ ಸಂಖ್ಯೆ',
    departureTime: 'ಹೊರಡುವ ಸಮಯ',
    arrivalTime: 'ತಲುಪುವ ಸಮಯ',
    route: 'ಮಾರ್ಗ',
    stopsVia: 'ನಿಲ್ದಾಣಗಳು / ಮಾರ್ಗವಾಗಿ',
    frequency: 'ಆವರ್ತನ',
    status: 'ಸ್ಥಿತಿ',
    all: 'ಎಲ್ಲಾ',
    onTime: 'ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ',
    delayed: 'ವಿಳಂಬ',
    scheduled: 'ನಿಗದಿತ',
    clickRowHint: 'ನಿಲ್ದಾಣಗಳ ಮಾರ್ಗ ನೋಡಲು ಸಾಲನ್ನು ಒತ್ತಿ',
    trackRouteLabel: 'ಮಾರ್ಗ, ನಿಲ್ದಾಣ ಅಥವಾ ಬಸ್ ಸಂಖ್ಯೆಯಿಂದ ಹುಡುಕಿ',
    trackRoutePlaceholder: 'ಮಾರ್ಗ, ನಿಲ್ದಾಣ ಅಥವಾ ಬಸ್ ಸಂಖ್ಯೆ ಹುಡುಕಿ...',
    myGps: 'ನನ್ನ GPS',
    liveBuses: 'ನೇರ ಬಸ್‌ಗಳು',
    active: 'ಸಕ್ರಿಯ',
    noLiveBuses: 'ಪ್ರಸ್ತುತ ಯಾವುದೇ ಬಸ್ ನೇರ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳುತ್ತಿಲ್ಲ',
    noLiveBusesSub:
      'ಚಾಲಕರು ಲೈವ್ ಹಂಚಿಕೆಯನ್ನು ಪ್ರಾರಂಭಿಸಿದ ತಕ್ಷಣ ಬಸ್ ಸ್ಥಳ, ದಿಕ್ಕು ಮತ್ತು ETA ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.',
    operationsTitle: 'ಮೈ ಬಸ್ ಕಾರ್ಯಾಚರಣೆ',
    driverTab: 'ಚಾಲಕ',
    adminTab: 'ಅಡ್ಮಿನ್',
    driverDispatch: 'ಚಾಲಕ ವಿಭಾಗ',
    driverSignIn: 'ಚಾಲಕ ಲಾಗಿನ್',
    registerDriver: 'ಹೊಸ ಚಾಲಕ ನೋಂದಣಿ',
    signIn: 'ಲಾಗಿನ್',
    newDriver: 'ಹೊಸ ಚಾಲಕ',
    driverId: 'ಚಾಲಕ ID',
    driverName: 'ಚಾಲಕರ ಹೆಸರು',
    assignedBusNo: 'ಬಸ್ ಸಂಖ್ಯೆ',
    pin: 'ಪಿನ್ (PIN)',
    continueToLocation: 'ಸ್ಥಳ ಅನುಮತಿಗೆ ಮುಂದುವರಿಯಿರಿ',
    createDriverAccount: 'ಚಾಲಕ ಖಾತೆ ತೆರೆಯಿರಿ',
    locationPermissionTitle: 'ಸ್ಥಳದ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ',
    locationPermissionDesc:
      'ಪ್ರಯಾಣಿಕರು ಮತ್ತು ಅಡ್ಮಿನ್ ನಿಮ್ಮ ಬಸ್‌ನ ನೇರ ಸ್ಥಳವನ್ನು ನೋಡಲು GPS ಅನುಮತಿ ನೀಡಿ.',
    allowLocationAccess: 'ಸ್ಥಳ ಅನುಮತಿ ನೀಡಿ',
    signOut: 'ಲಾಗ್ ಔಟ್',
    tripAndRoute: 'ಪ್ರಯಾಣ ಮತ್ತು ಮಾರ್ಗದ ವಿವರ',
    startingPoint: 'ಪ್ರಾರಂಭದ ಸ್ಥಳ',
    endingPoint: 'ತಲುಪುವ ಸ್ಥಳ',
    routePlaces:
      'ಮಾರ್ಗದ ನಿಲ್ದಾಣಗಳು (ಸ್ಥಳ ಟೈಪ್ ಮಾಡಿ Enter ಒತ್ತಿದರೆ ಉಳಿಸಿ ಹೊಸ ಬಾಕ್ಸ್ ಬರುತ್ತದೆ)',
    addPlace: 'ಸ್ಥಳ ಸೇರಿಸಿ',
    enterHint: 'ಉಳಿಸಲು ಮತ್ತು ಹೊಸ ಬ್ಲಾಕ್ ತೆರೆಯಲು Enter ಒತ್ತಿ',
    startSharing: 'ಸ್ಥಳ ಹಂಚಿಕೆ ಪ್ರಾರಂಭಿಸಿ',
    stopSharing: 'ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿ',
    sharingLive: 'ನೇರ ಹಂಚಿಕೆ ಸಕ್ರಿಯವಾಗಿದೆ...',
    standby: 'ಸಿದ್ಧವಾಗಿದೆ',
    updateBusStatus: 'ಬಸ್ ಸ್ಥಿತಿ / ತುರ್ತು ಮಾಹಿತಿ ನವೀಕರಿಸಿ',
    broadcastStatus: 'ಸ್ಥಿತಿ ನವೀಕರಣ ಕಳುಹಿಸಿ',
    statusNotePlaceholder:
      'ಹೆಚ್ಚುವರಿ ಟಿಪ್ಪಣಿ (ಉದಾ: ಸಿಟಿ ಮಾರ್ಕೆಟ್ ಬಳಿ ಟೈರ್ ಪಂಕ್ಚರ್)',
    kannadaTyping: 'ಕನ್ನಡ ಟೈಪಿಂಗ್',
    adminSignInTitle: 'ಅಡ್ಮಿನ್ ಲಾಗಿನ್',
    adminHubTitle: 'ಅಡ್ಮಿನ್ ನಿಯಂತ್ರಣ ಕೇಂದ್ರ',
    numberOfUsers: 'ಬಳಕೆದಾರರ ಸಂಖ್ಯೆ',
    manageBusTimings: 'ಬಸ್ ಸಮಯ ನಿರ್ವಹಣೆ',
    addBusTiming: 'ಹೊಸ ಬಸ್ ಸಮಯ ಸೇರಿಸಿ',
    liveBusesMonitor: 'ನೇರ ಬಸ್ ಮೇಲ್ವಿಚಾರಣೆ',
    needLocationForDest:
      'ನಿಮ್ಮ ಸ್ಥಳದ ಮೂಲಕ ಹಾದುಹೋಗುವ ಬಸ್‌ಗಳನ್ನು ನೋಡಲು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ನಮೂದಿಸಿ ಅಥವಾ GPS ಬಳಸಿ',
    detectMyLocation: 'ನನ್ನ ಸ್ಥಳ ಪತ್ತೆಹಚ್ಚಿ',
    installApp: 'ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್',
    installOnIos: 'ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್',
    iosInstallTitle: 'iPhone / iPad ನಲ್ಲಿ ಮೈ ಬಸ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ',
    iosInstallStep1: 'Safari ಟೂಲ್‌ಬಾರ್‌ನಲ್ಲಿರುವ Share ಬಟನ್ ಒತ್ತಿರಿ.',
    iosInstallStep2: 'ಕೆಳಗೆ ಸ್ಕ್ರಾಲ್ ಮಾಡಿ Add to Home Screen ಆಯ್ಕೆಮಾಡಿ.',
    browserInstallTitle: 'ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ ಮೈ ಬಸ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ',
    browserInstallStep1: 'ಬ್ರೌಸರ್ ಮೇಲಿನ ಮೂಲೆಯಲ್ಲಿರುವ ಮೆನು (⋮) ಒತ್ತಿರಿ.',
    browserInstallStep2: '"Install app" ಅಥವಾ "Add to Home screen" ಆಯ್ಕೆಮಾಡಿ.',
    inAppBrowserHint:
      'ನೀವು ಈ ಲಿಂಕ್ ಅನ್ನು WhatsApp ಅಥವಾ ಇತರ ಆ್ಯಪ್ ಒಳಗೆ ತೆರೆದಿದ್ದರೆ, ಲಿಂಕ್ ಕಾಪಿ ಮಾಡಿ Chrome (Android) ಅಥವಾ Safari (iPhone) ನಲ್ಲಿ ತೆರೆಯಿರಿ.',
    directInstallUnavailableHint:
      'ಈ ಟ್ಯಾಬ್‌ನಲ್ಲಿ ಬ್ರೌಸರ್ ಸ್ವಯಂಚಾಲಿತ ಇನ್‌ಸ್ಟಾಲ್ ಪಾಪ್‌ಅಪ್ ನೀಡಿಲ್ಲ (ಆ್ಯಪ್ ಈಗಾಗಲೇ ಇನ್‌ಸ್ಟಾಲ್ ಆಗಿದ್ದರೆ, Incognito/iOS Safari ನಲ್ಲಿದ್ದರೆ ಅಥವಾ ಹಿಂದೆ ರದ್ದುಗೊಳಿಸಿದ್ದರೆ ಹೀಗಾಗುತ್ತದೆ). ಬ್ರೌಸರ್ ಮೆನುವಿನಿಂದ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ:',
    copyAppLink: 'ಆ್ಯಪ್ ಲಿಂಕ್ ಕಾಪಿ ಮಾಡಿ',
    linkCopied: 'ಲಿಂಕ್ ಕಾಪಿಯಾಗಿದೆ!',
    installNowBtn: 'ಈಗಲೇ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ',
    scanToInstallQr: 'ಮೊಬೈಲ್‌ನಲ್ಲಿ ನೇರವಾಗಿ ತೆರೆಯಲು ಮತ್ತು ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಲು QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
    downloadQrBtn: 'QR ಡೌನ್‌ಲೋಡ್',
    close: 'ಮುಚ್ಚಿ',
    offlineMessage: 'ಆಫ್‌ಲೈನ್ ಮೋಡ್ — ಉಳಿಸಿದ ವೇಳಾಪಟ್ಟಿ ತೋರಿಸಲಾಗುತ್ತಿದೆ.',
    drivingLicenseNumber: 'ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಸಂಖ್ಯೆ',
    drivingLicensePhoto: 'ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಫೋಟೋ',
    uploadLicenseHint: 'ನಿಮ್ಮ ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್‌ನ ಸ್ಪಷ್ಟ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ (JPG, PNG, WebP)',
    newDriverRegistrations: 'ಹೊಸ ಚಾಲಕರ ನೋಂದಣಿ',
    registeredDrivers: 'ನೋಂದಾಯಿತ ಚಾಲಕರು',
    approveDriver: 'ಅನುಮೋದಿಸಿ',
    rejectDriver: 'ತಿರಸ್ಕರಿಸಿ',
    deleteDriver: 'ಅಳಿಸಿ',
    viewLicense: 'ಲೈಸೆನ್ಸ್ ನೋಡಿ',
    approved: 'ಅನುಮೋದಿಸಲಾಗಿದೆ',
    pending: 'ಬಾಕಿ ಇದೆ',
    rejected: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
    trackBusBtn: 'ಬಸ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ',
    trackingActiveBtn: 'ಟ್ರ್ಯಾಕ್ ಆಗುತ್ತಿದೆ',
    selectBusToTrackHint:
      'ನಕ್ಷೆಯಲ್ಲಿ ಬಸ್‌ನ ನೇರ ಸ್ಥಳವನ್ನು ನೋಡಲು ಪಟ್ಟಿಯಲ್ಲಿರುವ "ಬಸ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ" ಬಟನ್ ಒತ್ತಿರಿ.',
    stopAlertTitle: 'ನಿಲ್ದಾಣದ ಆಗಮನ ಸೂಚನೆ',
    stopAlertDesc:
      'ಈ ಬಸ್ ನಿಮ್ಮ ನಿಲ್ದಾಣದ ಸಮೀಪಕ್ಕೆ ಬಂದಾಗ ಪುಶ್ ನೋಟಿಫಿಕೇಶನ್ ಪಡೆಯಿರಿ.',
    selectStopLabel: 'ನಿಲ್ದಾಣ ಆಯ್ಕೆಮಾಡಿ',
    currentPinStop: 'ನನ್ನ ನಕ್ಷೆ / GPS ಪಿನ್',
    alertRadiusLabel: 'ಸೂಚನೆ ದೂರ',
    enableStopAlert: 'ಹತ್ತಿರ ಬಂದಾಗ ತಿಳಿಸಿ',
    disableStopAlert: 'ಸೂಚನೆ ನಿಲ್ಲಿಸಿ',
    alertArmedStatus: 'ಸೂಚನೆ ಸಕ್ರಿಯವಾಗಿದೆ',
    resolvingStop: 'ನಿಲ್ದಾಣ ಹುಡುಕುತ್ತಿದೆ...',
    stopGeocodeFailed:
      'ಆ ನಿಲ್ದಾಣದ ಸ್ಥಳ ಪತ್ತೆಯಾಗಲಿಲ್ಲ. ನಕ್ಷೆಯಲ್ಲಿ ನಿಮ್ಮ ಪಿನ್ ಒತ್ತಿ "ನನ್ನ ನಕ್ಷೆ / GPS ಪಿನ್" ಆಯ್ಕೆಮಾಡಿ.',
    permissionDeniedHint:
      'ಬ್ರೌಸರ್ ನೋಟಿಫಿಕೇಶನ್ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ — ಬದಲಿಗೆ ಇಲ್ಲಿಯೇ ತಕ್ಷಣದ ಸೂಚನೆ ಕಾಣಿಸುತ್ತದೆ.',
    approachingAlertPrefix: 'ಹತ್ತಿರ ಬರುತ್ತಿದೆ',
    showingTopBusesHint:
      '3 ಬಸ್‌ಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ · ನಿರ್ದಿಷ್ಟ ಬಸ್ ಹುಡುಕಲು ಮೇಲೆ ಹುಡುಕಿ',
    arrivingAtStopCol: 'ನಿಮ್ಮ ಸ್ಥಳಕ್ಕೆ ಬರುವ ಸಮಯ',
    enterStopForTime: 'ನಿಲ್ದಾಣ ನಮೂದಿಸಿ',
    liveScheduleBadge: 'ನೇರ ಸಮಯ',
    driverScheduleTitle: 'ಹೊರಡುವ ಮತ್ತು ತಲುಪುವ ಸಮಯ',
    reachingTime: 'ತಲುಪುವ ಸಮಯ',
    saveScheduleBtn: 'ಸಮಯ ಉಳಿಸಿ',
    scheduleSavedMsg: 'ಪ್ರಯಾಣದ ಹೊರಡುವ ಮತ್ತು ತಲುಪುವ ಸಮಯ ನವೀಕರಿಸಲಾಗಿದೆ.',
    tripDurationLabel: 'ಪ್ರಯಾಣ ಅವಧಿ',
    performanceOverview: 'ಕಾರ್ಯಕ್ಷಮತೆ ಅವಲೋಕನ',
    performanceOverviewDesc:
      'ಕಳೆದ 30 ದಿನಗಳಲ್ಲಿ ಚಾಲಕರ ಸಮಯಪಾಲನೆ ಮತ್ತು ಕಾರ್ಯಕ್ಷಮತೆ ವರದಿ.',
    activeLiveRestoredBanner:
      'ನಿಮ್ಮ ಬಸ್‌ನ ನೇರ ಸ್ಥಳ ಇನ್ನೂ ಹಂಚಿಕೆಯಾಗುತ್ತಿದೆ. ನೀವು ಕೆಳಗೆ ಯಾವಾಗ ಬೇಕಾದರೂ ಹಂಚಿಕೆಯನ್ನು ನಿಲ್ಲಿಸಬಹುದು.',
    resumeGpsBtn: 'GPS ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಿ',
    gpsResumedBanner: 'ಈ ಸಾಧನದಲ್ಲಿ ನೇರ GPS ಟ್ರ್ಯಾಕಿಂಗ್ ಮತ್ತೆ ಪ್ರಾರಂಭವಾಗಿದೆ.',
    completedToursTitle: 'ಪೂರ್ಣಗೊಂಡ ಪ್ರವಾಸಗಳು (Completed Tours)',
    completedToursHint:
      'ಮಾರ್ಗ, ನಿಲ್ದಾಣಗಳು ಮತ್ತು ಸಮಯವನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ತುಂಬಲು ಪೂರ್ಣಗೊಂಡ ಪ್ರವಾಸವನ್ನು ಒತ್ತಿರಿ.',
    noCompletedTours:
      'ಇನ್ನೂ ಯಾವುದೇ ಪ್ರವಾಸಗಳು ಉಳಿಸಲ್ಪಟ್ಟಿಲ್ಲ. ನೀವು ಪ್ರಯಾಣ ಮುಗಿಸಿ ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿದಾಗ ಇಲ್ಲಿ ಉಳಿಯುತ್ತದೆ.',
    tourLoadedMsg: 'ಪ್ರವಾಸದ ವಿವರಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ತುಂಬಲಾಗಿದೆ. ಹಂಚಿಕೆ ಪ್ರಾರಂಭಿಸಲು ಸಿದ್ಧವಾಗಿದೆ.',
    completedTimesLabel: 'ಬಾರಿ',
    mobileNumber: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ',
    totalRegisteredDriversAll: 'ನೋಂದಾಯಿತ ಒಟ್ಟು ಚಾಲಕರು (ಎಲ್ಲಾ)',
    searchBtn: 'ಹುಡುಕಿ',
    clearBtn: 'ತೆರವುಗೊಳಿಸಿ',
    searchDriverPlaceholder: 'ಚಾಲಕ ID, ಹೆಸರು, ಮೊಬೈಲ್ ಅಥವಾ ಬಸ್ ಸಂಖ್ಯೆ ಹುಡುಕಿ...',
    searchBusPlaceholder: 'ಬಸ್ ಸಂಖ್ಯೆ, ಚಾಲಕ ಅಥವಾ ಮಾರ್ಗ ಹುಡುಕಿ...',
    searchBusTimingPlaceholder: 'ಬಸ್ ಸಂಖ್ಯೆ, ಮಾರ್ಗ ಅಥವಾ ನಿಲ್ದಾಣ ಹುಡುಕಿ...',
    stoppedAlertDetailsTitle: 'ನಿಂತಿರುವ ಬಸ್ ವಿವರಗಳು',
    stoppedForMinutesLabel: 'ನಿಂತಿರುವ ಅವಧಿ',
    currentLocationLabel: 'ಪ್ರಸ್ತುತ ಸ್ಥಳ',
    viewOnLiveMap: 'ನೇರ ನಕ್ಷೆಯಲ್ಲಿ ನೋಡಿ',
    gpsAccuracyLabel: 'GPS ನಿಖರತೆ',
    lowNetworkNotice: 'ಕಡಿಮೆ ನೆಟ್‌ವರ್ಕ್ — ವೇಗವನ್ನು ಉಳಿಸಿ ಚಲನೆ ಮುಂದುವರಿದಿದೆ',
    trackRouteBtn: 'ಮಾರ್ಗ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ',
    selectRouteToTrackHint:
      'ನಕ್ಷೆಯಲ್ಲಿ ಬಸ್ ಸ್ಥಳ, ಮಾರ್ಗ ಮತ್ತು ಅಂತಿಮ ಸ್ಥಳವನ್ನು ನೋಡಲು ಬಸ್ ಮುಂದೆ ಇರುವ "ಮಾರ್ಗ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ" ಬಟನ್ ಒತ್ತಿರಿ.',
    endPointLabel: 'ಅಂತಿಮ ಸ್ಥಳ',
    callDriverBtn: 'ಚಾಲಕರಿಗೆ ಕರೆ ಮಾಡಿ',
    stoppedByAdminTitle: 'ಅಡ್ಮಿನ್ ಅವರಿಂದ ನಿಲ್ಲಿಸಲಾಗಿದೆ',
    backToAllDrivers: 'ಎಲ್ಲಾ ಚಾಲಕರು',
    allDriversDirectoryDesc:
      'ದೈನಂದಿನ ಲಾಗಿನ್, ಚಾಲನೆ ಕಿ.ಮೀ, ಕಾಯುವ ಸಮಯ, ಸಮಯಪಾಲನೆ, 5 ನಿಮಿಷಕ್ಕಿಂತ ಹೆಚ್ಚು ನಿಲುಗಡೆ ಮತ್ತು ಘಟನೆಗಳ ಸಂಖ್ಯೆ ನೋಡಲು ಚಾಲಕರನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    viewDriverMetrics: 'ವಿವರ ನೋಡಿ',
    dailyLoginsLabel: 'ದೈನಂದಿನ ಲಾಗಿನ್‌ಗಳು',
    kmDrivenLabel: 'ಚಲಿಸಿದ ಕಿ.ಮೀ (KM)',
    waitingTimeLabel: 'ಕಾಯುವ ಸಮಯ',
    punctualityLabel: 'ಸಮಯಪಾಲನೆ',
    over5MinStopsLabel: '5 ನಿಮಿಷಕ್ಕಿಂತ ಹೆಚ್ಚು ನಿಂತಿದ್ದು',
    delayedCountLabel: 'ವಿಳಂಬ (Delayed)',
    puncturedCountLabel: 'ಪಂಕ್ಚರ್ (Punctured)',
    accidentsCountLabel: 'ಅಪಘಾತ (Accidents)',
    driverPhoto: 'ಚಾಲಕರ ಫೋಟೋ',
    uploadDriverPhotoHint: 'ಚಾಲಕರ ಫೋಟೋ ಸೇರಿಸಿ (ಫೈಲ್ ಅಥವಾ ಕ್ಯಾಮೆರಾ)',
    uploadLicenseChoiceHint: 'ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಫೋಟೋ ಸೇರಿಸಿ (ಫೈಲ್ ಅಥವಾ ಕ್ಯಾಮೆರಾ)',
    photoSourcePromptTitle: 'ಫೋಟೋ ಆಯ್ಕೆ ವಿಧಾನ',
    photoSourcePromptDesc:
      'ನೀವು ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿರುವ ಫೈಲ್‌ನಿಂದ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಬಯಸುತ್ತೀರಾ ಅಥವಾ ಮೊಬೈಲ್ ಕ್ಯಾಮೆರಾ ಮೂಲಕ ಫೋಟೋ ತೆಗೆಯಲು ಬಯಸುತ್ತೀರಾ?',
    uploadExistingFile: 'ಹಳೆಯ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    captureMobileCamera: 'ಕ್ಯಾಮೆರಾ ಮೂಲಕ ಫೋಟೋ ತೆಗೆಯಿರಿ',
    capturePhotoBtn: 'ಫೋಟೋ ತೆಗೆಯಿರಿ',
    viewProfileBtn: 'ಪ್ರೊಫೈಲ್ ನೋಡಿ',
    driverProfileTitle: 'ಚಾಲಕರ ಪ್ರೊಫೈಲ್',
    editProfileBtn: 'ತಿದ್ದುಪಡಿ',
    saveProfileBtn: 'ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ',
    cancelBtn: 'ರದ್ದುಮಾಡಿ',
    profileSavedMsg: 'ಪ್ರೊಫೈಲ್ ನವೀಕರಿಸಲಾಗಿದೆ ಮತ್ತು ಅಡ್ಮಿನ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ.',
    notificationsBtn: 'ಸೂಚನೆಗಳು',
    notificationsTitle: 'ಚಾಲಕರ ಪ್ರೊಫೈಲ್ ನವೀಕರಣಗಳು',
    noNotificationsText: 'ಚಾಲಕರಿಂದ ಯಾವುದೇ ಪ್ರೊಫೈಲ್ ನವೀಕರಣ ಸೂಚನೆಗಳು ಬಂದಿಲ್ಲ.',
    markAllReadBtn: 'ಎಲ್ಲಾ ಓದಿದಂತೆ ಗುರುತಿಸಿ',
    clearAllBtn: 'ಎಲ್ಲಾ ತೆರವುಗೊಳಿಸಿ',
    updatedFieldsLabel: 'ಬದಲಾಯಿಸಿದ ವಿವರಗಳು',
    driverNotificationsTitle: 'ಚಾಲಕರ ಸೂಚನೆಗಳು',
    noDriverNotificationsText: 'ಅಡ್ಮಿನ್‌ನಿಂದ ಯಾವುದೇ ಸೂಚನೆಗಳು ಬಂದಿಲ್ಲ.',
    manualLocationBtn: 'ಕೈಯಾರೆ ಸ್ಥಳ',
    manualLocationModalTitle: 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಕೈಯಾರೆ ನಮೂದಿಸಿ',
    manualLocationModalDesc:
      'ದೂರ ಮತ್ತು ETA ಲೆಕ್ಕಾಚಾರಕ್ಕಾಗಿ ನಿಮ್ಮ ನಿಲ್ದಾಣ ಅಥವಾ ಪ್ರದೇಶದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಅಥವಾ ಕೆಳಗಿನ ನಿಲ್ದಾಣವನ್ನು ಒತ್ತಿರಿ).',
    manualLocationPlaceholder: 'ಉದಾ: ಬಿ ಸಿ ರೋಡ್, ಸ್ಟೇಟ್ ಬ್ಯಾಂಕ್, ಕಂಕನಾಡಿ...',
    setLocationBtn: 'ಸ್ಥಳ ಹೊಂದಿಸಿ',
    quickStopsLabel: 'ಮಾರ್ಗದ ನಿಲ್ದಾಣಗಳು',
    manualLocationNotFound:
      'ನಕ್ಷೆಯಲ್ಲಿ ಆ ಸ್ಥಳ ಪತ್ತೆಯಾಗಲಿಲ್ಲ. ನಗರದ ಹೆಸರನ್ನು ಸೇರಿಸಿ ಅಥವಾ ನೇರವಾಗಿ ನಕ್ಷೆಯ ಮೇಲೆ ಒತ್ತಿರಿ.',
    tapMapToSetLocationHint: 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹೊಂದಿಸಲು ನಕ್ಷೆಯ ಮೇಲೆ ಎಲ್ಲಿಯಾದರೂ ಒತ್ತಿರಿ',
    completedTripsTab: 'ಪೂರ್ಣಗೊಂಡ ಟ್ರಿಪ್‌ಗಳು',
    availableTripsTab: 'ಲಭ್ಯವಿರುವ ಟ್ರಿಪ್‌ಗಳು',
    startTourBtn: 'ಟೂರ್ ಪ್ರಾರಂಭಿಸಿ',
    availableTripsHint:
      'ಅಡ್ಮಿನ್ ಸೇರಿಸಿದ ವೇಳಾಪಟ್ಟಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ ಮತ್ತು ವಿವರಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ತುಂಬಲು "ಟೂರ್ ಪ್ರಾರಂಭಿಸಿ" ಒತ್ತಿರಿ.',
    noAvailableTrips: 'ಅಡ್ಮಿನ್ ಇನ್ನೂ ಯಾವುದೇ ಬಸ್ ವೇಳಾಪಟ್ಟಿಗಳನ್ನು ಸೇರಿಸಿಲ್ಲ.',
    noMatchingAvailableTrips: 'ನಿಮ್ಮ ಹುಡುಕಾಟಕ್ಕೆ ಯಾವುದೇ ವೇಳಾಪಟ್ಟಿ ಕಂಡುಬಂದಿಲ್ಲ.',
    searchTripsPlaceholder: 'ಬಸ್ ಸಂಖ್ಯೆ, ಮಾರ್ಗ ಅಥವಾ ನಿಲ್ದಾಣ ಹುಡುಕಿ...',
    incidentLabels: {
      Normal: 'ಸಾಮಾನ್ಯ',
      Delayed: 'ವಿಳಂಬ',
      Punctured: 'ಪಂಕ್ಚರ್',
      Breakdown: 'ಕೆಟ್ಟುನಿಂತಿದೆ',
      Accident: 'ಅಪಘಾತ',
      'Road Block': 'ರಸ್ತೆ ತಡೆ',
    },
  },
};
