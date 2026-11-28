import {Component,type ReactNode} from 'react';
import {AlertCircle,RotateCcw} from 'lucide-react';
export default class ErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<main className="auth-page" style={{alignItems:'center',justifyContent:'center',padding:40}}><section className="auth-card"><AlertCircle size={36} color="#702638"/><h2 style={{marginTop:20}}>Unable to display this screen</h2><p>Reload the application to reopen your workspace. Completed transactions remain saved in your local database.</p><button className="btn primary" onClick={()=>window.location.reload()}><RotateCcw size={17}/>Reload application</button></section></main>:this.props.children;}
}
