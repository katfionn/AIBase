import { ArrowLeft, Play, Save, ChevronRight, Download } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useReactFlow } from '@xyflow/react';
import { toast } from 'sonner';

export function CanvasHeader() {
  const navigate = useNavigate();
  const { agentId } = useParams();
  const { getNodes, getEdges, setNodes, setEdges } = useReactFlow();

  const handleSaveDraft = () => {
    const nodes = getNodes();
    const edges = getEdges();
    localStorage.setItem(`canvas_draft_${agentId || 'default'}`, JSON.stringify({ nodes, edges }));
    toast.success('Draft saved successfully');
  };

  const handleLoadDraft = () => {
    const dataStr = localStorage.getItem(`canvas_draft_${agentId || 'default'}`);
    if (dataStr) {
      try {
        const data = JSON.parse(dataStr);
        setNodes(data.nodes || []);
        setEdges(data.edges || []);
        toast.success('Draft loaded successfully');
      } catch (err) {
        toast.error('Failed to load draft');
      }
    } else {
      toast.info('No draft found');
    }
  };

  return (
    <div className="h-14 border-b border-white/10 bg-black/40 backdrop-blur-md flex items-center justify-between px-4 z-10 relative">
      <div className="flex items-center gap-4">
        <button 
          onClick={() => navigate('/workspace')}
          className="p-1.5 rounded-md hover:bg-white/10 text-white/70 hover:text-white transition-colors"
        >
          <ArrowLeft size={18} />
        </button>
        
        <div className="flex items-center text-sm">
          <span className="text-white/50 cursor-pointer hover:text-white transition-colors" onClick={() => navigate('/workspace')}>
            Workspace
          </span>
          <ChevronRight size={14} className="text-white/30 mx-2" />
          <span className="text-white font-medium">Canvas Agent {agentId ? `#${agentId.substring(0,4)}` : ''}</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button 
          onClick={handleLoadDraft}
          className="flex items-center gap-2 px-3 py-1.5 rounded-md hover:bg-white/10 text-white/70 hover:text-white text-sm font-medium transition-colors border border-transparent hover:border-white/10"
        >
          <Download size={14} />
          Load Draft
        </button>
        <button 
          onClick={handleSaveDraft}
          className="flex items-center gap-2 px-3 py-1.5 rounded-md hover:bg-white/10 text-white/70 hover:text-white text-sm font-medium transition-colors border border-transparent hover:border-white/10"
        >
          <Save size={14} />
          Save Draft
        </button>
        <button className="flex items-center gap-2 px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors shadow-[0_0_15px_rgba(37,99,235,0.3)] hover:shadow-[0_0_20px_rgba(37,99,235,0.5)]">
          <Play size={14} className="fill-white" />
          Deploy
        </button>
      </div>
    </div>
  );
}
