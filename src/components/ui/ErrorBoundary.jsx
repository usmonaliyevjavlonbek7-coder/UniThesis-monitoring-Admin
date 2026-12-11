import React from 'react';

export default class ErrorBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  reset = () => {
    try {
      window.localStorage.removeItem('unithesis:theme:v1');
    } catch {
      // Brauzer xotirasi yopiq bo‘lsa, sahifani qayta yuklashning o‘zi yetarli.
    }
    window.location.reload();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div className="max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-8 text-slate-900">
          <h1 className="text-lg font-bold">Ilovada kutilmagan xatolik yuz berdi</h1>
          <p className="text-sm text-slate-600">Saqlangan ma’lumotlar buzilgan bo‘lishi mumkin. Ularni asl holiga qaytarib, sahifani qayta yuklang.</p>
          <button onClick={this.reset} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Ma’lumotlarni asl holiga qaytarish</button>
        </div>
      </div>
    );
  }
}
