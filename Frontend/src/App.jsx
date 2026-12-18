import React, { useState, useEffect } from "react";
import "./App.css";
import UserManagement from "./Components/UserManagement/UserManagement";
import MySidebar from "./Components/Sidebar/Sidebar";
import InvoiceGenerator from "./Components/InvoiceGenerator/InvoiceGenerator";
import CustomerManagement from "./Components/CustomerManagement/CustomerManagement";
import Transporter from "./Components/Transporter/Transporter";
import PaymentManagement from "./Components/PaymentManagement/PaymentManagement";
import Challan from "./Components/Challan/Challan";
import FreightPayment from "./Components/FreightPayment/FreightPayment";
import CrossingStatement from "./Components/CrossingStatement/CrossingStatement";
import Cookies from 'js-cookie';
import LoginSignup from "./Components/LoginSignup/LoginSignup";
import TermsAndConditions from "./Components/TermsAndConditions/TermsAndConditions";
import ShipmentReportModule from "./Components/ShipmentReportModule/ShipmentReportModule";
import ExpenseManagement from "./Components/ExpenseManagement/ExpenseManagement";

const App = () => {
  const [isLightMode, setIsLightMode] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [activeComponent, setActiveComponent] = useState("InvoiceGenerator");
  const [modeOfView, setModeOfView] = useState("add");
  const [invoiceGrNumber, setInvoiceGrNumber] = useState(null);
  const [challanNumber, setChallanNumber] = useState(null);
  const [cxNumber, setCxNumber] = useState(null);

  // Function to read URL params and update state
  const updateStateFromURL = () => {
    const params = new URLSearchParams(window.location.search);
    const component = params.get('component') || 'InvoiceGenerator';
    const modeParam = params.get('mode');
    const gr = params.get('gr') || null;
    const challan = params.get('challan') || null;
    const cx = params.get('cx') || null;

    // For PaymentManagement with a GR but no explicit mode, use 'auto'
    // so the component determines add vs update based on payment status
    let mode;
    if (component === 'PaymentManagement' && gr && !modeParam) {
      mode = 'auto';
    } else if (component === 'PaymentManagement' && modeParam === 'auto') {
      mode = 'auto';
    } else {
      mode = modeParam || 'add';
    }

    setActiveComponent(component);
    setModeOfView(mode);
    setInvoiceGrNumber(gr);
    setChallanNumber(challan);
    setCxNumber(cx);
  };

  // Listen for popstate (browser back/forward)
  useEffect(() => {
    updateStateFromURL();
    const handlePopState = () => updateStateFromURL();
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Check for existing session on app load
  useEffect(() => {
    const userData = Cookies.get('userData');
    if (userData) {
      const user = JSON.parse(userData);
      setCurrentUser(user);
      setIsAuthenticated(true);
    }
  }, []);

  // --- PUBLIC ROUTE: Terms & Conditions (no login required) ---
  const currentPath = window.location.pathname;
  if (currentPath === '/TermsAndConditions') {
    return <TermsAndConditions />;
  }

  // --- PUBLIC ROUTE: Expense Management ---
  if (currentPath === '/ExpenseManagement') {
    return <ExpenseManagement currentUser={currentUser} isLightMode={isLightMode} />;
  }

  const change_theme = () => {
    setIsLightMode(!isLightMode);
  };

  const handleLoginSuccess = (user) => {
    Cookies.set('userData', JSON.stringify(user), { expires: 3/24 });
    setIsAuthenticated(true);
    setCurrentUser(user);
  };

  const handleLogout = () => {
    Cookies.remove('userData');
    Cookies.remove('userCredentials');
    setIsAuthenticated(false);
    setCurrentUser(null);
  };

  // Update URL when component, mode, GR, Challan, or CX changes
  const updateURL = (component, mode, gr, challan, cx) => {
    const params = new URLSearchParams();
    if (component) params.set('component', component);
    if (mode) params.set('mode', mode);
    if (gr) params.set('gr', gr);
    if (challan) params.set('challan', challan);
    if (cx) params.set('cx', cx);
    const newURL = `${window.location.pathname}?${params.toString()}`;
    window.history.pushState({}, '', newURL);
  };

  const handleSidebarItemClick = (component, mode) => {
    setActiveComponent(component);
    setModeOfView(mode);
    setInvoiceGrNumber(null);
    setChallanNumber(null);
    setCxNumber(null);
    updateURL(component, mode, null, null, null);
  };

  // Callbacks for InvoiceGenerator / PaymentManagement to update URL
  const handleModeChange = (newMode) => {
    setModeOfView(newMode);
    updateURL(activeComponent, newMode, invoiceGrNumber, challanNumber, cxNumber);
  };

  const handleGrChange = (newGr) => {
    setInvoiceGrNumber(newGr);
    setChallanNumber(null);
    setCxNumber(null);
    updateURL(activeComponent, modeOfView, newGr, null, null);
  };

  const handleChallanChange = (newChallan) => {
    setChallanNumber(newChallan);
    setInvoiceGrNumber(null);
    setCxNumber(null);
    updateURL(activeComponent, modeOfView, null, newChallan, null);
  };

  const handleCxChange = (newCx) => {
    setCxNumber(newCx);
    setInvoiceGrNumber(null);
    setChallanNumber(null);
    updateURL(activeComponent, modeOfView, null, null, newCx);
  };

  if (!isAuthenticated) {
    return (
      <div className={`appClass ${isLightMode ? "light-mode" : "dark-mode"}`}>
        <LoginSignup onLoginSuccess={handleLoginSuccess} />
      </div>
    );
  }

  const renderComponent = () => {
    switch (activeComponent) {
      case 'InvoiceGenerator':
        return <InvoiceGenerator 
          key={`InvoiceGenerator-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
          initialGrNumber={invoiceGrNumber}
          onModeChange={handleModeChange}
          onGrChange={handleGrChange}
        />;
      case 'Challan':
        return <Challan
          key={`Challan-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
          currentUser={currentUser.type}
          initialChallanNo={challanNumber}
          onChallanChange={handleChallanChange}
        />;
      case 'CrossingStatement':
        return <CrossingStatement 
          key={`CrossingStatement-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
          initialCxNumber={cxNumber}
          onCxChange={handleCxChange}
        />;
      case 'UserManagement':
        return <UserManagement 
          key={`UserManagement-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
        />;
      case 'CustomerManagement':
        return <CustomerManagement 
          key={`CustomerManagement-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
        />;
      case 'Transporter':
        return <Transporter 
          key={`Transporter-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
        />;
      case 'PaymentManagement':
        return <PaymentManagement 
          key={`PaymentManagement-${modeOfView}`}
          isLightMode={isLightMode}
          modeOfView={modeOfView}
          initialGrNumber={invoiceGrNumber}
          initialChallanNo={challanNumber}
          onGrChange={handleGrChange}
          onChallanChange={handleChallanChange}
        />;
      case 'FreightPayment':
        return <FreightPayment
          key={`FreightPayment-${modeOfView}`}
          isLightMode={isLightMode}
          currentUser={currentUser.type}
        />;
      case 'ExpenseManagement':
        return <ExpenseManagement currentUser={currentUser} isLightMode={isLightMode} />;
      case 'OSR':
        return <ShipmentReportModule isLightMode={isLightMode} />;
      case 'PBR':
        return <ShipmentReportModule isLightMode={isLightMode} modeOfView="PBR" />;
      case 'BR':
        return <ShipmentReportModule isLightMode={isLightMode} modeOfView="BR" />;
      case 'PPR':
        return <ShipmentReportModule isLightMode={isLightMode} modeOfView="PPR" />;
        case 'CHR':
          return <ShipmentReportModule isLightMode={isLightMode} modeOfView="CHR" />;
      case 'TODAY':
        return <ShipmentReportModule isLightMode={isLightMode} modeOfView="TODAY" />;
      default:
        return <div className="default-content">Select an option from the sidebar</div>;
    }
  };

  return (
    <div className={`appClass ${isLightMode ? "light-mode" : "dark-mode"}`}>
      <MySidebar
        isLightMode={isLightMode}
        currentUser={currentUser.type}
        onItemClick={handleSidebarItemClick}
        onThemeChange={change_theme}
        onLogout={handleLogout}
      >
        {renderComponent()}
      </MySidebar>
    </div>
  );
};

export default App;
