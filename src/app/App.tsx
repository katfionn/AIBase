import React, { useState, useRef, useEffect } from 'react';
import {
  Settings, User, Layers, Briefcase, AppWindow, Cpu, Database, Bell,
  Search, MenuSquare, ChevronDown, ChevronRight, LayoutTemplate, ChevronLeft,
  Plus, RotateCcw, Trash2, Edit2, ExternalLink, X, Image as ImageIcon, Eye,
  Code, Key, BookOpen, Upload, ArrowLeft, Copy, RefreshCw, CheckCircle2,
  MessageSquare, Workflow
} from 'lucide-react';
import { Toaster } from 'sonner';
import { WorkflowAgentPage } from './pages/WorkflowAgentPage';
import { ChatAgentPage } from './pages/ChatAgentPage';
import { WorkflowAppEditor } from './pages/WorkflowAppEditor';
import { ChatAppEditor } from './pages/ChatAppEditor';

export default function App() {
  // === 基础状态管理 ===
  const [activeMenu, setActiveMenu] = useState('business'); // 默认打开业务管理
  const [expandedMenus, setExpandedMenus] = useState(['app-group']); // 默认展开应用管理目录
  
  const [tabs, setTabs] = useState([
    { id: 'business', name: '业务线配置', active: false },
  ]);

  // === 设置模块独立状态 ===
  const [showSettings, setShowSettings] = useState(false);
  const [settingsView, setSettingsView] = useState('hub'); 

  // === 树状多级菜单配置 ===
  const menuItems: any[] = [
    { id: 'business', name: '业务管理', icon: <Briefcase size={20} /> },
    {
      id: 'app-group',
      name: '应用管理',
      icon: <AppWindow size={20} />,
      children: [
        { id: 'app', name: '应用列表' },
        { id: 'task', name: '任务管理' }
      ]
    },
    { 
      id: 'ai-group', 
      name: 'AI能力中心', 
      icon: <Cpu size={20} />,
      children: [
        { id: 'ai-text', name: '文本管理' },
        { id: 'ai-img', name: '生图管理' },
        { id: 'ai-audio', name: '音频管理' },
        { id: 'ai-video', name: '视频管理' },
        { 
          id: 'ai-asset-group', 
          name: '资产管理',
          children: [
            { id: 'ai-asset-preset', name: '预设管理' }
          ]
        }
      ]
    },
    { 
      id: 'model-group', 
      name: '模型管理', 
      icon: <Database size={20} />,
      children: [
        { id: 'model', name: 'AI模型' }
      ]
    },
  ];

  // 辅助函数：通过 id 递归查找菜单项名称
  const findMenuName = (id, items = menuItems) => {
    for (const item of items) {
      if (item.id === id) return item.name;
      if (item.children) {
        const childName = findMenuName(id, item.children);
        if (childName) return childName;
      }
    }
    return id;
  };

  const handleMenuClick = (item) => {
    // 如果是包含子菜单的父级组，仅做展开/折叠，不跳转
    if (item.children) {
      if (expandedMenus.includes(item.id)) {
        setExpandedMenus(expandedMenus.filter(id => id !== item.id));
      } else {
        setExpandedMenus([...expandedMenus, item.id]);
      }
      return;
    }

    // 如果是叶子节点，执行跳转和 Tab 逻辑
    setShowSettings(false);
    setActiveMenu(item.id);
    const menuName = item.name;
    
    if (!tabs.find(t => t.id === item.id)) {
      setTabs(tabs.map(t => ({...t, active: false})).concat([{ id: item.id, name: menuName, active: true }]));
    } else {
      setTabs(tabs.map(t => ({...t, active: t.id === item.id})));
    }
  };

  const handleTabClick = (id) => {
    setTabs(tabs.map(t => ({...t, active: t.id === id})));
    setActiveMenu(id);
  };

  const handleCloseTab = (e: any, id: any) => {
    e.stopPropagation();
    const newTabs = tabs.filter(t => t.id !== id);
    if (newTabs.length > 0) {
      const lastId = newTabs[newTabs.length - 1].id;
      setTabs(newTabs.map(t => ({ ...t, active: t.id === lastId })));
      setActiveMenu(lastId);
    } else {
      setTabs(newTabs);
    }
  };

  // 全局 Toast 状态
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 2500);
  };

  // ==========================================
  // 子组件：通知设置弹窗
  // ==========================================
  const ChannelModal = ({ isOpen, onClose }) => {
    const [channelType, setChannelType] = useState('feishu');
    if (!isOpen) return null;

    return (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center animate-in fade-in duration-200">
        <div className="bg-white rounded-xl w-[600px] shadow-2xl flex flex-col max-h-[90vh]">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
            <h3 className="text-lg font-bold text-gray-800">新增通知渠道</h3>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
          </div>
          
          <div className="p-6 overflow-y-auto flex-1 space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>渠道名称</label>
              <input type="text" className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500" placeholder="请输入渠道名称" />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">渠道类型</label>
              <div className="flex space-x-4">
                {['feishu', 'dingtalk', 'wecom'].map(type => (
                  <label key={type} className="flex items-center cursor-pointer">
                    <input type="radio" name="channelType" value={type} checked={channelType === type} onChange={(e) => setChannelType(e.target.value)} className="text-blue-600 mr-2" />
                    <span className="text-sm text-gray-700">{type === 'feishu' ? '飞书API' : type === 'dingtalk' ? '钉钉API' : '企微机器人'}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="bg-gray-50 p-4 rounded-lg border border-gray-100 space-y-4">
              {channelType === 'feishu' && (
                <>
                  <div className="flex justify-between items-center mb-2"><h4 className="text-sm font-semibold text-gray-800">飞书配置</h4><a href="#" className="text-xs text-blue-500 flex items-center"><ExternalLink size={12} className="mr-1"/> 飞书文档</a></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>App ID</label><input type="text" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>App Secret</label><input type="password" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                  <div><label className="block text-xs text-gray-600 mb-1">Encrypt Key</label><input type="text" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                </>
              )}
              {channelType === 'dingtalk' && (
                <>
                  <div className="flex justify-between items-center mb-2"><h4 className="text-sm font-semibold text-gray-800">钉钉配置</h4><a href="#" className="text-xs text-blue-500 flex items-center"><ExternalLink size={12} className="mr-1"/> 钉钉文档</a></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>Client ID</label><input type="text" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>Client Secret</label><input type="password" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                </>
              )}
              {channelType === 'wecom' && (
                <>
                  <div className="flex justify-between items-center mb-2"><h4 className="text-sm font-semibold text-gray-800">企微配置</h4><a href="#" className="text-xs text-blue-500 flex items-center"><ExternalLink size={12} className="mr-1"/> 企微文档</a></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>Token</label><input type="text" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                  <div><label className="block text-xs text-gray-600 mb-1"><span className="text-red-500 mr-1">*</span>AES Key</label><input type="password" className="w-full border border-gray-300 rounded-md px-3 py-1.5 text-sm" /></div>
                  <div className="pt-4 border-t border-gray-200 mt-4"><p className="text-xs text-gray-500 mb-2">配置完成后填入回调地址：</p><div className="bg-gray-100 px-3 py-2 rounded text-xs text-gray-700 font-mono mb-3">https://api.ai-platform.com/v1/webhook/wecom/receive</div></div>
                </>
              )}
            </div>
          </div>
          <div className="px-6 py-4 border-t border-gray-100 flex justify-end space-x-3 bg-gray-50 rounded-b-xl">
            <button onClick={onClose} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-100">取消</button>
            <button onClick={onClose} className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 shadow-sm">确认</button>
          </div>
        </div>
      </div>
    );
  };

  // ==========================================
  // 子组件：通知设置详情页
  // ==========================================
  const NotificationSettings = () => {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const mockData = [
      { id: '1001', name: '运营线_飞书报警群', creator: 'Admin', freq: '10/50', type: 'feishu' },
      { id: '1002', name: '核心服务_钉钉通知', creator: 'LiLei', freq: '0/100', type: 'dingtalk' },
    ];

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 py-4 flex items-center border-b border-gray-100 bg-gray-50">
          <button onClick={() => setSettingsView('hub')} className="mr-4 p-1.5 hover:bg-gray-200 rounded-md text-gray-500 transition-colors"><ChevronLeft size={20} /></button>
          <h2 className="text-lg font-bold text-gray-800 tracking-wide">通知设置</h2>
        </div>
        <div className="px-6 border-b border-gray-200 bg-white">
          <div className="flex"><div className="px-4 py-3 text-sm font-medium text-blue-600 border-b-2 border-blue-600 cursor-pointer">通知渠道</div></div>
        </div>
        <div className="flex-1 overflow-auto p-6 flex flex-col">
          <div className="flex justify-between items-center mb-6">
            <div className="flex space-x-3">
              <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="渠道ID" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none" /></div>
              <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="渠道名称" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-56 focus:outline-none" /></div>
              <button className="px-4 py-1.5 bg-gray-100 border border-gray-300 text-gray-700 rounded-md text-sm">查询</button>
            </div>
            <button onClick={() => setIsModalOpen(true)} className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-sm flex items-center"><Plus size={16} className="mr-1" /> 新增渠道</button>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-hidden flex-1">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">ID</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">名称</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建人</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">通知频率(分钟)</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {mockData.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{row.id}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 flex items-center"><span className={`w-2 h-2 rounded-full mr-2 ${row.type === 'feishu' ? 'bg-teal-400' : 'bg-blue-400'}`}></span>{row.name}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.creator}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500"><span className="bg-gray-100 text-gray-600 px-2 py-1 rounded font-mono text-xs">{row.freq}</span></td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                       <button className="text-blue-600 hover:text-blue-900 inline-flex items-center"><Edit2 size={14} className="mr-1"/> 编辑</button>
                       <button className="text-red-600 hover:text-red-900 inline-flex items-center"><Trash2 size={14} className="mr-1"/> 删除</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <ChannelModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
      </div>
    );
  };

  // ==========================================
  // 子组件：全局设置枢纽页
  // ==========================================
  const SettingsHub = () => (
    <div className="h-full w-full bg-[#f5f7fa] overflow-y-auto p-8 pt-10">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <div className="flex items-center pb-4 border-b border-gray-100 mb-6">
            <div className="w-1.5 h-5 bg-blue-600 rounded-full mr-3"></div><h3 className="text-lg font-bold text-gray-800 tracking-wide">通知与消息</h3>
          </div>
          <div className="flex gap-8">
            <div className="flex flex-col items-center cursor-pointer group w-24" onClick={() => setSettingsView('notifications')}>
              <div className="w-14 h-14 bg-gradient-to-br from-emerald-400 to-emerald-500 rounded-2xl shadow-sm flex items-center justify-center text-white mb-3 group-hover:-translate-y-1 transition-all"><Bell size={24} /></div>
              <span className="text-sm font-medium text-gray-600 group-hover:text-emerald-600">通知设置</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <div className="flex items-center pb-4 border-b border-gray-100 mb-6">
            <div className="w-1.5 h-5 bg-purple-500 rounded-full mr-3"></div><h3 className="text-lg font-bold text-gray-800 tracking-wide">系统偏好设置</h3>
          </div>
          <div className="flex gap-8">
            <div className="flex flex-col items-center cursor-pointer group w-24">
              <div className="w-14 h-14 bg-gradient-to-br from-gray-100 to-gray-200 rounded-2xl flex items-center justify-center text-gray-400 mb-3"><Settings size={24} /></div>
              <span className="text-sm font-medium text-gray-400">参数配置</span>
            </div>
            <div className="flex flex-col items-center cursor-pointer group w-24">
              <div className="w-14 h-14 bg-gradient-to-br from-gray-100 to-gray-200 rounded-2xl flex items-center justify-center text-gray-400 mb-3"><Database size={24} /></div>
              <span className="text-sm font-medium text-gray-400">缓存管理</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <div className="flex items-center pb-4 border-b border-gray-100 mb-6">
            <div className="w-1.5 h-5 bg-orange-500 rounded-full mr-3"></div><h3 className="text-lg font-bold text-gray-800 tracking-wide">权限与安全</h3>
          </div>
          <div className="flex gap-8">
            <div className="flex flex-col items-center cursor-pointer group w-24">
              <div className="w-14 h-14 bg-gradient-to-br from-gray-100 to-gray-200 rounded-2xl flex items-center justify-center text-gray-400 mb-3"><User size={24} /></div>
              <span className="text-sm font-medium text-gray-400">成员管理</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  // ==========================================
  // 子组件：业务管理模块
  // ==========================================
  const BusinessManagement = () => {
    const AVAILABLE_APPS = ['短视频脚本助手', '电商商品图生成', '海外社媒文案排版', '二次元头像盲盒', '内部HR答疑机器人', '品牌Logo设计工具', '多语言一键翻译', '游戏NPC对话生成'];
    const APP_APIS = {
      '短视频脚本助手': [{ method: 'POST', path: '/v1/video/script' }, { method: 'GET', path: '/v1/video/script/status' }],
      '电商商品图生成': [{ method: 'POST', path: '/v1/image/generate' }],
      '海外社媒文案排版': [{ method: 'POST', path: '/v1/text/format' }, { method: 'GET', path: '/v1/text/templates' }],
      '二次元头像盲盒': [{ method: 'POST', path: '/v1/image/avatar' }],
      '内部HR答疑机器人': [{ method: 'POST', path: '/v1/chat/completions' }],
      '品牌Logo设计工具': [{ method: 'POST', path: '/v1/design/logo' }],
      '多语言一键翻译': [{ method: 'POST', path: '/v1/translate' }],
      '游戏NPC对话生成': [{ method: 'POST', path: '/v1/game/npc/dialog' }, { method: 'GET', path: '/v1/game/npc/history' }],
    };

    const [tableData, setTableData] = useState([
      { id: 'b_001', name: '海外运营_A组', manager: '张三', contactType: 'email', contactValue: 'zhangsan@example.com', apps: ['海外社媒文案排版', '短视频脚本助手'], createTime: '2023-10-24 10:00:00', enableApi: true, apiConfigs: { '短视频脚本助手': ['POST /v1/video/script'], '海外社媒文案排版': ['POST /v1/text/format', 'GET /v1/text/templates'] }, enableFields: false, businessFields: [] },
      { id: 'b_002', name: '国内研发_架构组', manager: '李四', contactType: 'phone', contactArea: '+86', contactValue: '13800138000', apps: ['内部HR答疑机器人', '多语言一键翻译'], createTime: '2023-10-25 14:30:00', enableApi: false, apiConfigs: {}, enableFields: true, businessFields: [{ id: 1, field: 'user_level', meaning: '用户等级', mapping: 'lvl' }] },
      { id: 'b_003', name: '美术外包_C组', manager: '王五', contactType: 'email', contactValue: 'wangwu@example.com', apps: ['电商商品图生成', '品牌Logo设计工具', '二次元头像盲盒'], createTime: '2023-10-26 09:15:00', enableApi: false, apiConfigs: {}, enableFields: false, businessFields: [] },
      { id: 'b_004', name: '视频编导_D组', manager: '赵六', contactType: 'phone', contactArea: '+86', contactValue: '13912345678', apps: ['短视频脚本助手', '游戏NPC对话生成'], createTime: '2023-10-27 11:20:00', enableApi: false, apiConfigs: {}, enableFields: false, businessFields: [] },
    ]);

    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false); 
    const [isViewModalOpen, setIsViewModalOpen] = useState(false);
    const [isApiDocOpen, setIsApiDocOpen] = useState(false);
    const [viewData, setViewData] = useState(null);

    const [appSearchText, setAppSearchText] = useState('');
    const [showAppDropdown, setShowAppDropdown] = useState(false);
    const dropdownRef = useRef(null);

    const initialFormState = { name: '', manager: '', contactType: 'email', contactArea: '+86', contactValue: '', apps: [], enableApi: false, apiConfigs: {}, enableFields: false, businessFields: [{ id: Date.now(), field: '', meaning: '', mapping: '' }] };
    const [formData, setFormData] = useState(initialFormState);
    const [formErrors, setFormErrors] = useState({});

    useEffect(() => {
      const handleClickOutside = (event) => { if (dropdownRef.current && !dropdownRef.current.contains(event.target)) setShowAppDropdown(false); };
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleAdd = () => { setFormData(initialFormState); setFormErrors({}); setIsEditing(false); setIsDrawerOpen(true); };
    const handleEdit = (record) => { setFormData({ ...record, businessFields: record.businessFields?.length > 0 ? record.businessFields : initialFormState.businessFields }); setFormErrors({}); setIsEditing(true); setIsDrawerOpen(true); };
    const handleDelete = (id) => { if (window.confirm('警告：确定要删除该业务线吗？此操作不可恢复。')) setTableData(tableData.filter(item => item.id !== id)); };
    const handleView = (record) => { setViewData(record); setIsViewModalOpen(true); };

    const handleFormChange = (key, value) => { setFormData({ ...formData, [key]: value }); if (formErrors[key]) setFormErrors({ ...formErrors, [key]: '' }); };
    
    const handleSelectApp = (app) => {
      if (!formData.apps.includes(app)) {
        const newApps = [...formData.apps, app];
        let newApiConfigs = { ...formData.apiConfigs };
        if (formData.enableApi && APP_APIS[app]) newApiConfigs[app] = APP_APIS[app].map(api => `${api.method} ${api.path}`);
        handleFormChange('apps', newApps);
        setFormData(prev => ({ ...prev, apiConfigs: newApiConfigs }));
      }
      setAppSearchText('');
      setShowAppDropdown(false);
    };

    const handleRemoveApp = (appToRemove) => {
      const newApps = formData.apps.filter(app => app !== appToRemove);
      const newApiConfigs = { ...formData.apiConfigs }; delete newApiConfigs[appToRemove]; 
      setFormData({ ...formData, apps: newApps, apiConfigs: newApiConfigs });
    };

    const handleAddFieldRow = () => setFormData({ ...formData, businessFields: [...formData.businessFields, { id: Date.now(), field: '', meaning: '', mapping: '' }] });
    const handleRemoveFieldRow = (id) => setFormData({ ...formData, businessFields: formData.businessFields.filter(item => item.id !== id) });
    const handleFieldChange = (id, key, value) => { setFormData({ ...formData, businessFields: formData.businessFields.map(item => item.id === id ? { ...item, [key]: value } : item) }); if (formErrors.businessFields) setFormErrors({ ...formErrors, businessFields: '' }); };

    const handleApiToggle = (appName, apiString) => {
      const appConfigs = formData.apiConfigs[appName] || [];
      let newAppConfigs = appConfigs.includes(apiString) ? appConfigs.filter(api => api !== apiString) : [...appConfigs, apiString]; 
      setFormData({ ...formData, apiConfigs: { ...formData.apiConfigs, [appName]: newAppConfigs } });
    };

    const handleSubmit = () => {
      const errors = {};
      if (!formData.name.trim()) errors.name = '不能为空';
      if (!formData.manager.trim()) errors.manager = '不能为空';
      if (!formData.contactValue.trim()) errors.contactValue = '不能为空';
      if (formData.apps.length === 0) errors.apps = '请至少开通一个应用';
      if (formData.enableFields && formData.businessFields.some(item => !item.field.trim() || !item.meaning.trim())) errors.businessFields = '请确保“业务字段”和“含义”均已填写';
      if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }

      if (isEditing) setTableData(tableData.map(item => item.id === formData.id ? { ...formData } : item));
      else setTableData([{ ...formData, id: `b_${Date.now()}`, createTime: new Date().toLocaleString() }, ...tableData]);
      setIsDrawerOpen(false);
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 py-4 border-b border-gray-100 bg-gray-50 flex flex-col gap-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-bold text-gray-800 tracking-wide">业务线配置</h2>
            <button onClick={handleAdd} className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 flex items-center shadow-sm transition-colors"><Plus size={16} className="mr-1" /> 添加业务线</button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
             <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="业务线名称" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>
             <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><User size={16} /></span><input type="text" placeholder="负责人" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-32 focus:outline-none focus:border-blue-500" /></div>
             <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="联系方式" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>
             <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><AppWindow size={16} /></span><input type="text" placeholder="已开通应用" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>
             <button className="px-4 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50 shadow-sm">查询</button>
             <button className="px-4 py-1.5 text-gray-500 hover:text-gray-700 text-sm flex items-center"><RotateCcw size={14} className="mr-1"/> 重置</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-white relative">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">业务线名称</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">联系人</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">联系方式</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">已开通应用</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {tableData.map((row) => (
                <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 flex items-center"><div className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mr-2 text-xs font-bold">{row.manager.charAt(0)}</div>{row.manager}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 font-mono">{row.contactType === 'phone' ? `${row.contactArea} ` : ''}{row.contactValue}</td>
                  <td className="px-6 py-4 text-sm text-gray-500 max-w-[280px]"><div className="flex flex-wrap gap-1.5">{row.apps.map(app => <span key={app} className="px-2 py-1 bg-gray-50 text-gray-700 border border-gray-200 rounded text-xs shadow-sm">{app}</span>)}</div></td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.createTime}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                     <button onClick={() => handleView(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="查看"><Eye size={16}/></button>
                     <button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="编辑"><Edit2 size={16}/></button>
                     <button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors" title="删除"><Trash2 size={16}/></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {isViewModalOpen && viewData && (
          <div className="absolute inset-0 z-[40] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity" onClick={() => setIsViewModalOpen(false)}></div>
            <div className="relative bg-white w-[600px] max-h-[85vh] rounded-xl shadow-2xl flex flex-col animate-in zoom-in-95 duration-200">
              <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50 rounded-t-xl"><h3 className="text-lg font-bold text-gray-800 flex items-center"><Eye size={18} className="mr-2 text-blue-600" />业务线详情</h3><button onClick={() => setIsViewModalOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button></div>
              <div className="p-6 overflow-y-auto space-y-6">
                <div>
                  <h4 className="text-sm font-bold text-gray-800 mb-3 border-l-2 border-blue-600 pl-2">基础信息</h4>
                  <div className="grid grid-cols-2 gap-4 bg-gray-50 p-4 rounded-lg border border-gray-100 text-sm">
                    <div><span className="text-gray-500">业务线名称：</span><span className="font-medium text-gray-900">{viewData.name}</span></div>
                    <div><span className="text-gray-500">创建时间：</span><span className="text-gray-900">{viewData.createTime}</span></div>
                    <div><span className="text-gray-500">负责人：</span><span className="text-gray-900">{viewData.manager}</span></div>
                    <div>
                      <span className="text-gray-500">联系方式：</span>
                      <span className="text-gray-900 font-mono">{viewData.contactType === 'phone' ? `${viewData.contactArea} ` : ''}{viewData.contactValue}</span>
                    </div>
                  </div>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-gray-800 mb-3 border-l-2 border-blue-600 pl-2">已开通应用</h4>
                  <div className="flex flex-wrap gap-2">
                    {viewData.apps.length > 0 ? viewData.apps.map(app => (
                      <span key={app} className="px-3 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded text-sm shadow-sm">{app}</span>
                    )) : <span className="text-sm text-gray-400">暂未开通任何应用</span>}
                  </div>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-gray-800 mb-3 border-l-2 border-blue-600 pl-2">能力分配状态</h4>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 bg-white border border-gray-200 rounded-lg">
                      <div className="flex items-center"><Code size={18} className={`mr-2 ${viewData.enableApi ? 'text-green-500' : 'text-gray-400'}`} /><span className="text-sm font-medium text-gray-700">API 调用能力</span></div>
                      <span className={`text-xs px-2 py-1 rounded-full ${viewData.enableApi ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{viewData.enableApi ? '已开启' : '未开启'}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-white border border-gray-200 rounded-lg">
                      <div className="flex items-center"><LayoutTemplate size={18} className={`mr-2 ${viewData.enableFields ? 'text-green-500' : 'text-gray-400'}`} /><span className="text-sm font-medium text-gray-700">业务字段映射</span></div>
                      <span className={`text-xs px-2 py-1 rounded-full ${viewData.enableFields ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{viewData.enableFields ? '已开启' : '未开启'}</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end rounded-b-xl">
                {viewData.enableApi && <button onClick={() => setIsApiDocOpen(true)} className="w-full py-2 bg-[#1e293b] text-white rounded-md text-sm hover:bg-[#0f172a] shadow flex items-center justify-center font-medium transition-colors"><BookOpen size={16} className="mr-2" />查看 API 对接文档</button>}
              </div>
            </div>
          </div>
        )}

        {isApiDocOpen && viewData && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center">
             <div className="absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity" onClick={() => setIsApiDocOpen(false)}></div>
             <div className="relative bg-[#0d1117] w-[800px] h-[80vh] rounded-xl shadow-2xl flex flex-col border border-gray-700 animate-in slide-in-from-bottom-8 duration-300">
               <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between bg-[#161b22] rounded-t-xl"><div className="flex items-center text-gray-200"><Code size={18} className="mr-2 text-blue-400" /><h3 className="text-md font-semibold font-mono tracking-wide">API Integration Reference</h3><span className="ml-3 px-2 py-0.5 bg-gray-800 border border-gray-600 rounded text-xs text-gray-400 font-sans">{viewData.name}</span></div><button onClick={() => setIsApiDocOpen(false)} className="text-gray-400 hover:text-white transition-colors"><X size={20} /></button></div>
               <div className="flex-1 overflow-y-auto p-6 space-y-8 text-gray-300">
                  <section><h4 className="text-lg text-white font-bold mb-3 flex items-center"><Key size={18} className="mr-2"/> 1. 鉴权方式 (Authentication)</h4><div className="bg-[#161b22] p-4 rounded-lg border border-gray-700 font-mono text-sm shadow-inner"><span className="text-purple-400">Authorization</span>: Bearer <span className="text-green-400">&lt;YOUR_BUSINESS_TOKEN&gt;</span></div></section>
                  <section>
                    <h4 className="text-lg text-white font-bold mb-4 flex items-center"><Layers size={18} className="mr-2"/> 2. 授权调用的接口清单</h4>
                    <div className="space-y-6">
                      {Object.entries(viewData.apiConfigs).map(([appName, apis]) => (
                        <div key={appName}><h5 className="text-sm font-semibold text-blue-300 mb-3 border-b border-gray-700 pb-2">模块：{appName}</h5>
                          <div className="space-y-3">{apis.map(api => {
                            const [method, path] = api.split(' ');
                            return (<div key={api} className="bg-[#161b22] rounded-lg border border-gray-800 overflow-hidden"><div className="px-4 py-2 bg-[#1c2128] border-b border-gray-800 flex items-center font-mono text-sm"><span className={`font-bold mr-3 ${method==='POST'?'text-green-400':'text-blue-400'}`}>{method}</span><span className="text-gray-300">{path}</span></div></div>);
                          })}</div>
                        </div>
                      ))}
                    </div>
                  </section>
               </div>
            </div>
          </div>
        )}

        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end overflow-hidden">
            <div className="absolute inset-0 bg-black/30 transition-opacity backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col transform transition-transform animate-in slide-in-from-right duration-300">
              <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-white shrink-0"><h3 className="text-lg font-bold text-gray-800">{isEditing ? '编辑业务线' : '添加业务线'}</h3><button onClick={() => setIsDrawerOpen(false)} className="text-gray-400 hover:text-gray-600 bg-gray-50 hover:bg-gray-100 p-1.5 rounded-full transition-colors"><X size={18} /></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                <div className="space-y-5"><h4 className="text-sm font-bold text-gray-800 border-l-2 border-blue-600 pl-2">基础信息</h4>
                  <input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className={`w-full border ${formErrors.name ? 'border-red-500 ring-1 ring-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all`} placeholder="业务线名称" />
                  <input type="text" value={formData.manager} onChange={(e) => handleFormChange('manager', e.target.value)} className={`w-full border ${formErrors.manager ? 'border-red-500 ring-1 ring-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all`} placeholder="联系人" />
                  <div className="flex items-start">
                    <select value={formData.contactType} onChange={(e) => { handleFormChange('contactType', e.target.value); handleFormChange('contactValue', ''); }} className="w-28 border border-r-0 border-gray-300 rounded-l-md px-3 py-2 text-sm focus:outline-none bg-gray-50 h-[38px]"><option value="email">邮箱</option><option value="phone">手机号</option></select>
                    {formData.contactType === 'phone' && <select value={formData.contactArea} onChange={(e) => handleFormChange('contactArea', e.target.value)} className="w-20 border border-r-0 border-gray-300 px-2 py-2 text-sm focus:outline-none bg-white h-[38px]"><option value="+86">+86</option></select>}
                    <input type="text" value={formData.contactValue} onChange={(e) => handleFormChange('contactValue', e.target.value)} className={`flex-1 border ${formErrors.contactValue ? 'border-red-500 ring-1 ring-red-500 z-10' : 'border-gray-300'} rounded-r-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 h-[38px] transition-all`} placeholder="联系方式" />
                  </div>
                </div>

                <div className="space-y-4"><h4 className="text-sm font-bold text-gray-800 border-l-2 border-blue-600 pl-2">应用配置</h4>
                  <div className="relative" ref={dropdownRef}>
                    <div className="flex items-center border border-gray-300 rounded-md px-3 py-2 bg-white cursor-text" onClick={() => setShowAppDropdown(true)}><Search size={16} className="text-gray-400 mr-2 shrink-0" /><input type="text" value={appSearchText} onChange={(e) => { setAppSearchText(e.target.value); setShowAppDropdown(true); }} placeholder="点击搜索或选择应用..." className="w-full text-sm focus:outline-none" /></div>
                    {showAppDropdown && (
                      <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-y-auto">
                        <ul className="py-1">
                          {AVAILABLE_APPS.filter(a => !formData.apps.includes(a)).map(app => (
                            <li key={app} onClick={() => handleSelectApp(app)} className="px-4 py-2.5 text-sm text-gray-700 hover:bg-blue-50 cursor-pointer flex justify-between group"><span>{app}</span><Plus size={14} className="text-blue-500 opacity-0 group-hover:opacity-100" /></li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {formData.apps.length > 0 && <div className="flex flex-wrap gap-2 mt-4 p-4 bg-gray-50 rounded-lg border border-gray-100"><div className="flex flex-wrap gap-2">{formData.apps.map(app => <div key={app} className="flex items-center bg-white border border-gray-200 text-gray-700 px-3 py-1.5 rounded-md text-sm shadow-sm group"><span>{app}</span><button onClick={() => handleRemoveApp(app)} className="ml-2 text-gray-400 hover:text-red-500 rounded-full p-0.5 transition-colors"><X size={14} /></button></div>)}</div></div>}
                  </div>
                </div>

                <div className="space-y-4"><h4 className="text-sm font-bold text-gray-800 border-l-2 border-blue-600 pl-2">能力分配</h4>
                  <div className="flex flex-col p-4 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="flex items-center justify-between">
                      <div><h5 className="text-sm font-medium text-gray-800">API调用</h5></div>
                      <button onClick={() => { const newE = !formData.enableApi; let newApiC = { ...formData.apiConfigs }; if (newE) formData.apps.forEach(app => { if (!newApiC[app] && APP_APIS[app]) newApiC[app] = APP_APIS[app].map(api => `${api.method} ${api.path}`); }); setFormData({ ...formData, enableApi: newE, apiConfigs: newApiC }); }} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.enableApi ? 'bg-blue-600' : 'bg-gray-300'}`}><span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.enableApi ? 'translate-x-6' : 'translate-x-1'}`} /></button>
                    </div>
                    {formData.enableApi && (
                      <div className="mt-4 pt-4 border-t border-gray-200 space-y-4 animate-in fade-in">
                        {formData.apps.map(app => (
                          <div key={app} className="bg-white p-3 rounded border border-gray-200"><h6 className="text-xs font-bold text-gray-700 mb-2">{app}</h6>
                            {APP_APIS[app] ? <div className="grid grid-cols-1 gap-2">{APP_APIS[app].map(api => { const apiString = `${api.method} ${api.path}`; const isChecked = formData.apiConfigs[app]?.includes(apiString); return (<label key={apiString} className="flex items-center cursor-pointer group"><input type="checkbox" className="hidden" checked={isChecked || false} onChange={() => handleApiToggle(app, apiString)}/><div className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center mr-2 ${isChecked ? 'bg-blue-600 border-blue-600' : 'border-gray-300'}`}>{isChecked && <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>}</div><span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-green-50 text-green-700 mr-2">{api.method}</span><span className="text-xs text-gray-600 font-mono">{api.path}</span></label>); })}</div> : <span className="text-xs text-gray-400">无接口</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  <div className="flex flex-col p-4 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="flex items-center justify-between">
                      <div><h5 className="text-sm font-medium text-gray-800">业务字段</h5></div>
                      <button onClick={() => handleFormChange('enableFields', !formData.enableFields)} className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.enableFields ? 'bg-blue-600' : 'bg-gray-300'}`}><span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.enableFields ? 'translate-x-6' : 'translate-x-1'}`} /></button>
                    </div>
                    {formData.enableFields && (
                      <div className="mt-4 pt-4 border-t border-gray-200 animate-in fade-in">
                        <div className="space-y-2">
                          {formData.businessFields.map((field) => (
                            <div key={field.id} className="flex items-start gap-2">
                              <input type="text" placeholder="如: user_level" value={field.field} onChange={(e) => handleFieldChange(field.id, 'field', e.target.value)} className="flex-[3] min-w-0 border border-gray-300 rounded px-2 py-1.5 text-xs focus:outline-none focus:border-blue-500" />
                              <input type="text" placeholder="如: 用户等级" value={field.meaning} onChange={(e) => handleFieldChange(field.id, 'meaning', e.target.value)} className="flex-[3] min-w-0 border border-gray-300 rounded px-2 py-1.5 text-xs focus:outline-none focus:border-blue-500" />
                              <input type="text" placeholder="如: lvl" value={field.mapping} onChange={(e) => handleFieldChange(field.id, 'mapping', e.target.value)} className="flex-[3] min-w-0 border border-gray-300 rounded px-2 py-1.5 text-xs focus:outline-none focus:border-blue-500" />
                              <button onClick={() => handleRemoveFieldRow(field.id)} disabled={formData.businessFields.length === 1} className="w-8 h-7 flex items-center justify-center rounded shrink-0 text-gray-400 hover:text-red-500 transition-colors"><Trash2 size={14} /></button>
                            </div>
                          ))}
                        </div>
                        <button onClick={handleAddFieldRow} className="mt-3 text-xs text-blue-600 flex items-center hover:text-blue-800 transition-colors"><Plus size={14} className="mr-1" /> 添加业务字段</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end space-x-3 shrink-0">
                <button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-white transition-colors">取消</button>
                <button onClick={handleSubmit} className="px-6 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 transition-colors shadow-sm">确定</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：应用管理模块 (完整阶段一至四)
  // ==========================================
  const AppManagement = () => {
    const [currentView, setCurrentView] = useState('list');
    const [activeAppType, setActiveAppType] = useState<'simple' | 'workflow' | 'chat'>('simple');
    const [configuringApp, setConfiguringApp] = useState<any>(null);
    const [isConfigReadOnly, setIsConfigReadOnly] = useState(false);
    const [selectedAgentApp, setSelectedAgentApp] = useState<any>(null);

    // 工作流应用 mock 数据
    const [workflowApps, setWorkflowApps] = useState([
      { id: 'wf_001', name: '小说推文分镜生成', desc: '基于章节内容自动生成视觉分镜与镜头描述', creator: 'Admin', updateTime: '2024-01-12 14:30', runs: 156, status: 'published' },
      { id: 'wf_002', name: '客服邮件自动分类', desc: '智能分类并优先级排序客服邮件', creator: 'LiLei', updateTime: '2024-01-10 09:20', runs: 1342, status: 'published' },
      { id: 'wf_003', name: '品牌Logo生成流', desc: '多模型协同生成品牌 Logo 候选方案', creator: 'Admin', updateTime: '2024-01-08 16:45', runs: 38, status: 'unpublished' },
    ]);

    // 对话型应用 mock 数据
    const [chatApps, setChatApps] = useState([
      { id: 'ch_001', name: '产品需求评审助手', desc: '辅助产品经理评审需求并发现潜在问题', creator: 'Admin', updateTime: '2024-01-15 11:10', conversations: 87, status: 'published' },
      { id: 'ch_002', name: '代码 Review 助手', desc: 'AI 代码审查与优化建议', creator: 'HanMeimei', updateTime: '2024-01-14 18:00', conversations: 234, status: 'published' },
      { id: 'ch_003', name: '内部 HR 答疑', desc: '基于企业知识库的 HR 政策答疑', creator: 'Admin', updateTime: '2024-01-09 10:30', conversations: 65, status: 'unpublished' },
    ]);

    const MOCK_MODELS = [
      { id: 'text/gpt-4o', name: 'GPT-4 Omni (文本生成)' },
      { id: 'text/claude-3', name: 'Claude 3 Opus (文本生成)' },
      { id: 'img/midjourney', name: 'Midjourney V6 (图片生成)' },
      { id: 'img/dalle-3', name: 'DALL-E 3 (图片生成)' },
      { id: 'audio/tts-1', name: 'OpenAI TTS (音频生成)' },
      { id: 'video/sora', name: 'Sora (视频生成)' }
    ];
    
    const MOCK_PRESETS = [
      { id: 'p1', name: '专业资深文案专家' },
      { id: 'p2', name: '二次元风格画师' },
      { id: 'p3', name: '影视级镜头语言指导' }
    ];

    const [tableData, setTableData] = useState([
      { id: 'app_1001', name: '短视频脚本助手', desc: '输入主题自动生成抖音爆款脚本', capability: 'text/gpt-4o', calls: 12543, creator: 'Admin', updateTime: '2023-11-01', iconUrl: '', status: 'published', config: { capabilityId: 'text/gpt-4o', promptPreset: 'p1', promptTemplate: '请帮我写脚本...', enableTranslation: false } },
      { id: 'app_1002', name: '电商商品图生成', desc: '根据白底图生成场景图', capability: 'img/midjourney', calls: 890, creator: 'LiLei', updateTime: '2023-11-02', iconUrl: '', status: 'unpublished', config: { capabilityId: 'img/midjourney', promptPreset: 'p2', promptTemplate: 'A photography of {{user_input}}', enableTranslation: true } },
      { id: 'app_1003', name: '内部HR答疑', desc: '企业知识库HR答疑', capability: 'text/claude-3', calls: 342, creator: 'HanMeimei', updateTime: '2023-11-02', iconUrl: '', status: 'published', config: null },
      { id: 'app_1004', name: '游戏NPC语音', desc: '转化为音频', capability: 'audio/tts-1', calls: 56, creator: 'Admin', updateTime: '2023-11-03', iconUrl: '', status: 'unpublished', config: null },
    ]);

    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [isEditBasicInfoMode, setIsEditBasicInfoMode] = useState(false); 
    const [createForm, setCreateForm] = useState({ name: '', desc: '', iconUrl: '', iconFile: null });
    const [createErrors, setCreateErrors] = useState({});
    const fileInputRef = useRef(null);

    const [configForm, setConfigForm] = useState({
      capabilityId: '',
      promptPreset: '',
      promptTemplate: '{{user_input}}',
      enableTranslation: false
    });

    const handleOpenCreate = () => {
      setCreateForm({ name: '', desc: '', iconUrl: '', iconFile: null });
      setCreateErrors({});
      setIsEditBasicInfoMode(false);
      setIsCreateModalOpen(true);
    };

    const handleOpenEditBasicInfo = () => {
      setCreateForm({ name: configuringApp.name, desc: configuringApp.desc, iconUrl: configuringApp.iconUrl, iconFile: null });
      setCreateErrors({});
      setIsEditBasicInfoMode(true);
      setIsCreateModalOpen(true);
    };

    const handleIconChange = (e) => {
      const file = e.target.files[0];
      if (file) {
        if (!['image/jpeg', 'image/png', 'image/x-icon'].includes(file.type)) {
          setCreateErrors({ ...createErrors, icon: '仅支持 jpg、png、ico 格式' });
          return;
        }
        const previewUrl = URL.createObjectURL(file);
        setCreateForm({ ...createForm, iconFile: file, iconUrl: previewUrl });
        if (createErrors.icon) setCreateErrors({ ...createErrors, icon: '' });
      }
    };

    const handleCreateSubmit = () => {
      const errors = {};
      if (!createForm.name.trim()) errors.name = '应用名称不能为空';
      else if (createForm.name.length > 20) errors.name = '应用名称最多20个字符';
      if (createForm.desc.length > 100) errors.desc = '应用描述最多100个字符';

      if (Object.keys(errors).length > 0) { setCreateErrors(errors); return; }

      if (isEditBasicInfoMode && configuringApp) {
        const updatedApp = { ...configuringApp, name: createForm.name, desc: createForm.desc, iconUrl: createForm.iconUrl };
        setTableData(tableData.map(item => item.id === configuringApp.id ? updatedApp : item));
        setConfiguringApp(updatedApp);
        setIsCreateModalOpen(false);
      } else {
        const newApp = {
          id: `app_${Date.now().toString().slice(-4)}`,
          name: createForm.name,
          desc: createForm.desc,
          capability: '尚未配置',
          calls: 0,
          creator: 'Admin',
          updateTime: new Date().toLocaleString(),
          iconUrl: createForm.iconUrl,
          status: 'unpublished', 
          config: null
        };
        setTableData([newApp, ...tableData]);
        setIsCreateModalOpen(false);

        setConfigForm({ capabilityId: '', promptPreset: '', promptTemplate: '{{user_input}}', enableTranslation: false });
        setConfiguringApp(newApp);
        setIsConfigReadOnly(false);
        setCurrentView('config');
      }
    };

    const handleEditApp = (app) => {
      setConfiguringApp(app);
      if (app.config) setConfigForm(app.config);
      else setConfigForm({ capabilityId: '', promptPreset: '', promptTemplate: '{{user_input}}', enableTranslation: false });
      setIsConfigReadOnly(false);
      setCurrentView('config');
    };

    const handleViewApp = (app) => {
      setConfiguringApp(app);
      if (app.config) setConfigForm(app.config);
      else setConfigForm({ capabilityId: '', promptPreset: '', promptTemplate: '尚未配置内容', enableTranslation: false });
      setIsConfigReadOnly(true);
      setCurrentView('config');
    };

    const handleDeleteApp = (id) => {
      if (window.confirm('警告：确定要删除该应用吗？删除后相关的调用记录可能受影响，此操作不可恢复。')) {
        setTableData(tableData.filter(item => item.id !== id));
      }
    };

    const handleSaveConfig = (newStatus = configuringApp.status) => {
      setTableData(tableData.map(item => {
        if (item.id === configuringApp.id) {
          return { 
            ...item, 
            capability: configForm.capabilityId || '尚未配置',
            config: configForm, 
            status: newStatus, 
            updateTime: new Date().toLocaleString() 
          };
        }
        return item;
      }));
      setCurrentView('list');
    };

    if (currentView === 'list') {
      return (
        <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
          <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6">
            <button
              onClick={() => setActiveAppType('simple')}
              className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeAppType === 'simple' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >简单应用</button>
            <button
              onClick={() => setActiveAppType('workflow')}
              className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeAppType === 'workflow' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >工作流应用</button>
            <button
              onClick={() => setActiveAppType('chat')}
              className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeAppType === 'chat' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >对话型应用</button>
          </div>

          <div className="px-6 py-4 border-b border-gray-100 flex flex-col gap-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-gray-800 tracking-wide">
                {activeAppType === 'simple' ? '应用列表' : activeAppType === 'workflow' ? '工作流应用' : '对话型应用'}
              </h2>
              {activeAppType === 'simple' && (
                <button onClick={handleOpenCreate} className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm flex items-center shadow-sm hover:bg-blue-700 transition-colors"><Plus size={16} className="mr-1" /> 创建应用</button>
              )}
              {activeAppType === 'workflow' && (
                <button
                  onClick={() => {
                    const newApp = { id: `wf_${Date.now().toString().slice(-4)}`, name: '新建工作流', desc: '请编辑此工作流', creator: 'Admin', updateTime: new Date().toLocaleString(), runs: 0, status: 'unpublished' };
                    setWorkflowApps([newApp, ...workflowApps]);
                    setSelectedAgentApp(newApp);
                    setCurrentView('workflow-editor');
                  }}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm flex items-center shadow-sm hover:bg-blue-700 transition-colors"
                ><Plus size={16} className="mr-1" /> 创建工作流</button>
              )}
              {activeAppType === 'chat' && (
                <button
                  onClick={() => {
                    const newApp = { id: `ch_${Date.now().toString().slice(-4)}`, name: '新建对话 Agent', desc: '请编辑此对话 Agent', creator: 'Admin', updateTime: new Date().toLocaleString(), conversations: 0, status: 'unpublished' };
                    setChatApps([newApp, ...chatApps]);
                    setSelectedAgentApp(newApp);
                    setCurrentView('chat-editor');
                  }}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm flex items-center shadow-sm hover:bg-blue-700 transition-colors"
                ><Plus size={16} className="mr-1" /> 创建对话 Agent</button>
              )}
            </div>

            {activeAppType === 'simple' && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="应用名称" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>

                <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><LayoutTemplate size={16} /></span><input type="text" placeholder="应用描述" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-48 focus:outline-none focus:border-blue-500" /></div>

                <select className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 text-gray-600 w-32 bg-white">
                  <option value="">全部状态</option>
                  <option value="published">已上架</option>
                  <option value="unpublished">未上架</option>
                </select>

                <select className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 text-gray-600 w-36 bg-white">
                  <option value="">全部 AI 能力</option>
                  <option value="text">文本生成 (text)</option>
                  <option value="img">图片生成 (img)</option>
                </select>

                <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><User size={16} /></span><input type="text" placeholder="创建人" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-32 focus:outline-none focus:border-blue-500" /></div>

                <button className="px-4 py-1.5 bg-white border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50 shadow-sm transition-colors">查询</button>
                <button className="px-4 py-1.5 text-gray-500 hover:text-gray-700 text-sm flex items-center"><RotateCcw size={14} className="mr-1"/> 重置</button>
              </div>
            )}
          </div>

          {activeAppType === 'simple' && (
          <div className="flex-1 overflow-auto bg-white relative">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用ID</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用名称</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用描述</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">上架状态</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">调用次数</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建人</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-100">
                {tableData.map((row) => (
                  <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap text-xs text-gray-500 font-mono">{row.id}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 flex items-center">
                      {row.iconUrl ? <img src={row.iconUrl} alt="icon" className="w-8 h-8 rounded-lg object-cover mr-3 border border-gray-200 shadow-sm" /> : <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-100 to-indigo-100 flex items-center justify-center mr-3 text-blue-600 shrink-0"><AppWindow size={16} /></div>}
                      <span className="leading-tight">{row.name}</span>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500 max-w-[200px] truncate" title={row.desc}>{row.desc || '-'}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      <span className={`px-2 py-1 rounded text-xs font-mono ${row.capability === '尚未配置' ? 'bg-orange-50 text-orange-600 border border-orange-100' : 'bg-blue-50 text-blue-700 border border-blue-100'}`}>{row.capability}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`px-2 py-1 rounded text-xs ${row.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{row.status === 'published' ? '已上架' : '未上架'}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 font-mono">{row.calls.toLocaleString()}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.creator}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                       <button onClick={() => handleViewApp(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="查看配置"><Eye size={16}/></button>
                       <button onClick={() => handleEditApp(row)} className="text-blue-600 hover:text-blue-800 inline-flex items-center transition-colors" title="编辑配置"><Settings size={16} className="mr-1"/> 配置</button>
                       <button onClick={() => handleDeleteApp(row.id)} className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors" title="删除"><Trash2 size={16}/></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}

          {activeAppType === 'workflow' && (
            <div className="flex-1 overflow-auto bg-white relative">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用ID</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用名称</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用描述</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">上架状态</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">执行次数</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建人</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">更新时间</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-100">
                  {workflowApps.map((row) => (
                    <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-xs text-gray-500 font-mono">{row.id}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 flex items-center">
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-100 to-indigo-100 flex items-center justify-center mr-3 text-purple-600 shrink-0"><Workflow size={16} /></div>
                        <span className="leading-tight">{row.name}</span>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500 max-w-[280px] truncate" title={row.desc}>{row.desc || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        <span className={`px-2 py-1 rounded text-xs ${row.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{row.status === 'published' ? '已上架' : '未上架'}</span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 font-mono">{row.runs.toLocaleString()}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.creator}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.updateTime}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                        <button
                          onClick={() => { setSelectedAgentApp(row); setCurrentView('workflow-editor'); }}
                          className="text-blue-600 hover:text-blue-800 inline-flex items-center transition-colors"
                          title="编辑工作流"
                        ><Edit2 size={16} className="mr-1"/> 编辑</button>
                        <button
                          onClick={() => {
                            if (window.confirm('确定要删除该工作流应用吗？')) {
                              setWorkflowApps(workflowApps.filter(a => a.id !== row.id));
                              showToast('删除成功', 'success');
                            }
                          }}
                          className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors"
                          title="删除"
                        ><Trash2 size={16}/></button>
                      </td>
                    </tr>
                  ))}
                  {workflowApps.length === 0 && (
                    <tr><td colSpan={8} className="px-6 py-12 text-center text-gray-400 text-sm">暂无工作流应用，点击右上角创建</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeAppType === 'chat' && (
            <div className="flex-1 overflow-auto bg-white relative">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用ID</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用名称</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用描述</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">上架状态</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">对话数</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建人</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">更新时间</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-100">
                  {chatApps.map((row) => (
                    <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-xs text-gray-500 font-mono">{row.id}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 flex items-center">
                        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-100 to-teal-100 flex items-center justify-center mr-3 text-emerald-600 shrink-0"><MessageSquare size={16} /></div>
                        <span className="leading-tight">{row.name}</span>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500 max-w-[280px] truncate" title={row.desc}>{row.desc || '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        <span className={`px-2 py-1 rounded text-xs ${row.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{row.status === 'published' ? '已上架' : '未上架'}</span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 font-mono">{row.conversations.toLocaleString()}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.creator}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.updateTime}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                        <button
                          onClick={() => { setSelectedAgentApp(row); setCurrentView('chat-editor'); }}
                          className="text-blue-600 hover:text-blue-800 inline-flex items-center transition-colors"
                          title="编辑对话 Agent"
                        ><Edit2 size={16} className="mr-1"/> 编辑</button>
                        <button
                          onClick={() => {
                            if (window.confirm('确定要删除该对话 Agent 吗？')) {
                              setChatApps(chatApps.filter(a => a.id !== row.id));
                              showToast('删除成功', 'success');
                            }
                          }}
                          className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors"
                          title="删除"
                        ><Trash2 size={16}/></button>
                      </td>
                    </tr>
                  ))}
                  {chatApps.length === 0 && (
                    <tr><td colSpan={8} className="px-6 py-12 text-center text-gray-400 text-sm">暂无对话 Agent，点击右上角创建</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div className="px-6 py-3 border-t border-gray-100 bg-white flex items-center justify-between text-sm text-gray-500">
             <div>共 {activeAppType === 'simple' ? tableData.length : activeAppType === 'workflow' ? workflowApps.length : chatApps.length} 条数据</div>
             <select className="border border-gray-300 rounded px-2 py-1 focus:outline-none focus:border-blue-500">
               <option>10 条/页</option>
             </select>
          </div>

          {/* 创建/编辑基础信息弹窗 */}
          {isCreateModalOpen && (
            <div className="absolute inset-0 z-[40] flex items-center justify-center">
              <div className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity" onClick={() => setIsCreateModalOpen(false)}></div>
              <div className="relative bg-white w-[520px] rounded-2xl shadow-2xl flex flex-col animate-in zoom-in-95 duration-200">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between"><h3 className="text-lg font-bold text-gray-800">{isEditBasicInfoMode ? '编辑基础信息' : '创建新应用'}</h3><button onClick={() => setIsCreateModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors"><X size={20} /></button></div>
                <div className="p-6 space-y-6">
                  <div className="flex flex-col items-center justify-center">
                    <div className="relative w-24 h-24 rounded-2xl border-2 border-dashed border-gray-300 bg-gray-50 flex flex-col items-center justify-center cursor-pointer hover:border-blue-500 hover:bg-blue-50 overflow-hidden group transition-colors" onClick={() => fileInputRef.current.click()}>
                      {createForm.iconUrl ? <><img src={createForm.iconUrl} alt="preview" className="w-full h-full object-cover" /><div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"><Edit2 size={20} /></div></> : <><Upload size={28} className="text-gray-400 group-hover:text-blue-500 mb-2 transition-colors" /><span className="text-xs text-gray-500 group-hover:text-blue-500 transition-colors">上传图标</span></>}
                    </div>
                    <input type="file" ref={fileInputRef} className="hidden" accept=".jpg,.jpeg,.png,.ico" onChange={handleIconChange} />
                    {createErrors.icon && <p className="text-red-500 text-xs mt-1">{createErrors.icon}</p>}
                  </div>
                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between items-center mb-1"><label className="block text-sm font-medium text-gray-700"><span className="text-red-500 mr-1">*</span>应用名称</label><span className={`text-xs ${createForm.name.length > 20 ? 'text-red-500' : 'text-gray-400'}`}>{createForm.name.length}/20</span></div>
                      <input type="text" value={createForm.name} onChange={(e) => { setCreateForm({ ...createForm, name: e.target.value }); if (createErrors.name) setCreateErrors({ ...createErrors, name: '' }); }} className={`w-full border ${createErrors.name ? 'border-red-500' : 'border-gray-300'} rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 transition-colors`} placeholder="给应用起个好记的名字" />
                      {createErrors.name && <p className="text-red-500 text-xs mt-1">{createErrors.name}</p>}
                    </div>
                    <div>
                      <div className="flex justify-between items-center mb-1"><label className="block text-sm font-medium text-gray-700">应用描述</label><span className={`text-xs ${createForm.desc.length > 100 ? 'text-red-500' : 'text-gray-400'}`}>{createForm.desc.length}/100</span></div>
                      <textarea value={createForm.desc} onChange={(e) => { setCreateForm({ ...createForm, desc: e.target.value }); if (createErrors.desc) setCreateErrors({ ...createErrors, desc: '' }); }} rows={3} className={`w-full border ${createErrors.desc ? 'border-red-500' : 'border-gray-300'} rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 resize-none transition-colors`} placeholder="描述该应用的主要用途和功能..." />
                    </div>
                  </div>
                </div>
                <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end space-x-3 rounded-b-2xl">
                  <button onClick={() => setIsCreateModalOpen(false)} className="px-5 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-white transition-colors">取消</button>
                  <button onClick={handleCreateSubmit} className="px-5 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 shadow-md transition-colors">{isEditBasicInfoMode ? '保存修改' : '下一步，进入配置'}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (currentView === 'workflow-editor' && selectedAgentApp) {
      return (
        <WorkflowAppEditor
          app={selectedAgentApp}
          onBack={() => { setCurrentView('list'); setSelectedAgentApp(null); }}
          onSave={(status) => {
            if (status) {
              setWorkflowApps(workflowApps.map(a => a.id === selectedAgentApp.id ? { ...a, status, updateTime: new Date().toLocaleString() } : a));
            } else {
              setWorkflowApps(workflowApps.map(a => a.id === selectedAgentApp.id ? { ...a, updateTime: new Date().toLocaleString() } : a));
            }
          }}
        />
      );
    }

    if (currentView === 'chat-editor' && selectedAgentApp) {
      return (
        <ChatAppEditor
          app={selectedAgentApp}
          onBack={() => { setCurrentView('list'); setSelectedAgentApp(null); }}
          onSave={(status) => {
            if (status) {
              setChatApps(chatApps.map(a => a.id === selectedAgentApp.id ? { ...a, status, updateTime: new Date().toLocaleString() } : a));
            } else {
              setChatApps(chatApps.map(a => a.id === selectedAgentApp.id ? { ...a, updateTime: new Date().toLocaleString() } : a));
            }
          }}
        />
      );
    }

    if (currentView === 'config' && configuringApp) {
      const modelType = configForm.capabilityId ? configForm.capabilityId.split('/')[0] : '';
      const showTranslation = modelType && modelType !== 'text' && modelType !== 'audio';
      const isNonTextModel = modelType && modelType !== 'text';

      return (
        <div className="h-full flex flex-col bg-[#f8f9fa] rounded-xl overflow-hidden relative animate-in fade-in slide-in-from-bottom-4 duration-300 border border-gray-200">
          <div className="h-16 px-6 border-b border-gray-200 bg-white flex items-center justify-between shrink-0 shadow-sm z-10">
            <div className="flex items-center">
              <button onClick={() => setCurrentView('list')} className="mr-4 p-2 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-gray-800 transition-colors"><ArrowLeft size={20} className="transition-transform group-hover:-translate-x-1" /></button>
              <div className="flex items-center">
                {configuringApp.iconUrl ? <img src={configuringApp.iconUrl} alt="icon" className="w-8 h-8 rounded-lg object-cover mr-3 border border-gray-200 shadow-sm" /> : <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center mr-3 shadow-md shadow-blue-500/20"><AppWindow size={16} /></div>}
                <div>
                  <h2 className="text-base font-bold text-gray-800 leading-tight flex items-center">
                    {configuringApp.name}
                    {!isConfigReadOnly && (
                       <button onClick={handleOpenEditBasicInfo} className="ml-2 text-gray-400 hover:text-blue-600 transition-colors" title="编辑应用基础信息">
                          <Settings size={14} />
                       </button>
                    )}
                    {isConfigReadOnly && <span className="ml-2 px-1.5 py-0.5 bg-gray-100 text-gray-500 border border-gray-200 rounded text-[10px] font-medium">只读模式</span>}
                  </h2>
                  <p className="text-[10px] text-gray-500 font-mono">App ID: {configuringApp.id} <span className="ml-2">|</span> 状态: {configuringApp.status === 'published' ? '已上架' : '未上架'}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center space-x-3">
               <button className="px-5 py-1.5 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 font-medium transition-colors">预览测试</button>
               {!isConfigReadOnly && (
                 <div className="relative group inline-block">
                    <button onClick={() => handleSaveConfig(configuringApp.status)} className="px-5 py-1.5 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 shadow-sm font-medium flex items-center h-full transition-colors">
                      保存配置 <ChevronDown size={14} className="ml-1 opacity-80" />
                    </button>
                    <div className="absolute top-full right-0 mt-1 hidden group-hover:block w-36 bg-white rounded-lg shadow-xl border border-gray-100 z-50 overflow-hidden">
                      <button onClick={() => handleSaveConfig('published')} className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 transition-colors font-medium border-b border-gray-50">
                        🚀 保存并上架
                      </button>
                      <button onClick={() => handleSaveConfig('unpublished')} className="w-full text-left px-4 py-2.5 text-sm text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors">
                        ⬇️ 保存并下架
                      </button>
                    </div>
                 </div>
               )}
            </div>
          </div>

          <div className="flex-1 overflow-auto p-6 lg:p-8">
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 lg:p-8 space-y-8">
                
                <div>
                  <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-3 border-blue-600 pl-2">1. 选择 AI 能力</h3>
                  <div className="max-w-md">
                    <label className="block text-xs font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>必选项</label>
                    <select 
                      disabled={isConfigReadOnly}
                      value={configForm.capabilityId} 
                      onChange={(e) => setConfigForm({ ...configForm, capabilityId: e.target.value, enableTranslation: false })} 
                      className={`w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none transition-colors ${isConfigReadOnly ? 'bg-gray-50 text-gray-500 cursor-not-allowed' : 'bg-white focus:border-blue-500'}`}
                    >
                      <option value="" disabled>请选择一个底层 AI 能力...</option>
                      {MOCK_MODELS.map(model => <option key={model.id} value={model.id}>{model.id} - {model.name}</option>)}
                    </select>
                  </div>
                </div>

                <hr className="border-gray-100" />

                <div className={`transition-opacity duration-300 ${!configForm.capabilityId && !isConfigReadOnly ? 'opacity-40 pointer-events-none' : 'opacity-100'}`}>
                  <h3 className="text-sm font-bold text-gray-800 mb-4 border-l-3 border-blue-600 pl-2 flex justify-between items-center">
                    <span>2. 提示词 (Prompt) 引擎配置</span>
                    {showTranslation && (
                      <div className="flex items-center space-x-2 text-sm font-normal">
                        <span className="text-gray-600">调用前自动翻译为目标语言</span>
                        <button 
                          disabled={isConfigReadOnly}
                          onClick={() => setConfigForm({ ...configForm, enableTranslation: !configForm.enableTranslation })} 
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${configForm.enableTranslation ? 'bg-blue-600' : 'bg-gray-300'} ${isConfigReadOnly ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                          <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${configForm.enableTranslation ? 'translate-x-4' : 'translate-x-1'}`} />
                        </button>
                      </div>
                    )}
                  </h3>
                  
                  <div className="space-y-5 bg-gray-50 p-5 rounded-lg border border-gray-200">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">引入提示词预设 (系统级)</label>
                      <select 
                        disabled={isConfigReadOnly}
                        value={configForm.promptPreset} 
                        onChange={(e) => setConfigForm({ ...configForm, promptPreset: e.target.value })} 
                        className={`w-full md:w-1/2 border border-gray-300 rounded-lg px-4 py-2 text-sm focus:outline-none transition-colors ${isConfigReadOnly ? 'bg-gray-50 text-gray-500 cursor-not-allowed' : 'bg-white focus:border-blue-500'}`}
                      >
                        <option value="">不使用预设</option>
                        {MOCK_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                      </select>
                    </div>

                    <div>
                      <div className="flex justify-between items-end mb-2">
                        <label className="block text-sm font-medium text-gray-700">业务提示词模板 (Template)</label>
                        {!isConfigReadOnly && (
                          <div className="flex gap-2">
                             <button onClick={() => setConfigForm({ ...configForm, promptTemplate: configForm.promptTemplate + '{{user_input}}' })} className="text-xs bg-white border border-gray-300 px-2 py-1 rounded hover:bg-gray-100 text-gray-600 transition-colors">插入 {'{{user_input}}'}</button>
                             {!isNonTextModel && <button className="text-xs bg-white border border-gray-300 px-2 py-1 rounded hover:bg-gray-100 text-gray-600 transition-colors">插入系统变量...</button>}
                          </div>
                        )}
                      </div>
                      <textarea 
                        disabled={isConfigReadOnly}
                        value={configForm.promptTemplate} 
                        onChange={(e) => setConfigForm({ ...configForm, promptTemplate: e.target.value })} 
                        rows={6} 
                        className={`w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:outline-none font-mono leading-relaxed transition-colors ${isConfigReadOnly ? 'bg-gray-50 text-gray-500 cursor-not-allowed' : 'bg-white focus:border-blue-500'}`} 
                        placeholder={isNonTextModel ? "非文本模型模板目前仅支持包含 {{user_input}} 变量..." : "支持 {{user_input}} 及其他系统/业务变量..."} 
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return null;
  }

  // ==========================================
  // 子组件：任务管理模块 (新增)
  // ==========================================
  const TaskManagement = ({ showToast }) => {
    const [activeTab, setActiveTab] = useState('processing'); // processing, completed, failed
    
    // 模拟数据
    const [tasks, setTasks] = useState([
      { id: 'TSK-89321', createTime: '2023-11-04 10:20:00', appType: 'simple', appName: '短视频脚本助手', businessLine: '海外运营_A组', status: 'processing', errorCode: null },
      { id: 'TSK-89320', createTime: '2023-11-04 10:15:32', appType: 'workflow', appName: '小说推文分镜生成', businessLine: '美术外包_C组', status: 'processing', errorCode: null },
      { id: 'TSK-89318', createTime: '2023-11-04 09:40:11', appType: 'simple', appName: '电商商品图生成', businessLine: '国内研发_架构组', status: 'completed', errorCode: null },
      { id: 'TSK-89315', createTime: '2023-11-04 09:12:05', appType: 'pipeline', appName: '多语言本地化批处理', businessLine: '平台调试', status: 'completed', errorCode: null },
      { id: 'TSK-89310', createTime: '2023-11-04 08:30:00', appType: 'simple', appName: '游戏NPC语音', businessLine: '视频编导_D组', status: 'failed', errorCode: 'ERR_TIMEOUT' },
      { id: 'TSK-89305', createTime: '2023-11-04 08:15:22', appType: 'workflow', appName: '品牌Logo生成流', businessLine: '平台调试', status: 'failed', errorCode: 'ERR_MODEL_OFFLINE' },
    ]);

    const handleCopyError = (task) => {
      const copyText = `任务ID: ${task.id}\n报错代码: ${task.errorCode}`;
      navigator.clipboard.writeText(copyText).then(() => {
        showToast('复制成功', 'success');
      }).catch(() => {
        showToast('复制失败，请重试', 'error');
      });
    };

    const handleRetry = (task) => {
      if (window.confirm(`确定要后台重试任务 ${task.id} 吗？`)) {
        const newTask = {
          ...task,
          id: `TSK-${Math.floor(Math.random() * 90000) + 10000}`,
          createTime: new Date().toLocaleString(),
          status: 'processing',
          businessLine: '平台调试', // PRD: 重试的记录需标记为平台调试
          errorCode: null
        };
        setTasks([newTask, ...tasks]);
        showToast('已加入重试队列', 'success');
      }
    };

    const filteredTasks = tasks.filter(t => t.status === activeTab);

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6">
          <button onClick={() => setActiveTab('processing')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'processing' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>进行中</button>
          <button onClick={() => setActiveTab('completed')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'completed' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>已完成</button>
          <button onClick={() => setActiveTab('failed')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'failed' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>已失败</button>
        </div>

        <div className="px-6 py-4 border-b border-gray-100 flex flex-col gap-4">
          <h2 className="text-lg font-bold text-gray-800 tracking-wide">任务监控与检索</h2>
          
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={16} /></span><input type="text" placeholder="任务 ID" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-36 focus:outline-none focus:border-blue-500" /></div>
            <input type="date" className="px-3 py-1.5 border border-gray-300 rounded-md text-sm text-gray-600 focus:outline-none focus:border-blue-500" title="创建时间" />
            <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Briefcase size={16} /></span><input type="text" placeholder="业务线名称" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>
            
            <select className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 text-gray-600 w-36 bg-white">
              <option value="">全部报错代码</option>
              <option value="ERR_TIMEOUT">ERR_TIMEOUT</option>
              <option value="ERR_RATE_LIMIT">ERR_RATE_LIMIT</option>
              <option value="ERR_MODEL_OFFLINE">ERR_MODEL_OFFLINE</option>
            </select>

            <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><AppWindow size={16} /></span><input type="text" placeholder="应用名称" className="pl-9 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-40 focus:outline-none focus:border-blue-500" /></div>
            <select className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500 text-gray-600 w-36 bg-white">
              <option value="">全部应用类型</option>
              <option value="simple">简单应用</option>
              <option value="workflow">工作流应用</option>
              <option value="pipeline">管道流应用</option>
            </select>
            
            <button className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 shadow-sm transition-colors ml-auto">查询</button>
            <button className="px-4 py-1.5 text-gray-500 hover:text-gray-700 text-sm flex items-center"><RotateCcw size={14} className="mr-1"/> 重置</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-white relative">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">任务ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">任务创建时间</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用类型</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">应用名称</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">业务线</th>
                {activeTab === 'failed' && (
                  <>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">报错代码</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {filteredTasks.length === 0 ? (
                <tr>
                  <td colSpan={activeTab === 'failed' ? 7 : 5} className="px-6 py-12 text-center text-gray-400 text-sm">
                     没有符合条件的任务记录
                  </td>
                </tr>
              ) : (
                filteredTasks.map((row) => (
                  <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-mono text-gray-600">{row.id}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.createTime}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`px-2 py-1 rounded text-xs ${row.appType === 'simple' ? 'bg-blue-100 text-blue-700' : row.appType === 'workflow' ? 'bg-purple-100 text-purple-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {row.appType === 'simple' ? '简单应用' : row.appType === 'workflow' ? '工作流应用' : '管道流应用'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.appName}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`${row.businessLine === '平台调试' ? 'bg-orange-100 text-orange-700 px-2 py-0.5 rounded text-xs font-medium' : 'text-gray-600'}`}>
                        {row.businessLine}
                      </span>
                    </td>
                    {activeTab === 'failed' && (
                      <>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-bold font-mono text-red-600">{row.errorCode}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-4">
                           <button onClick={() => handleCopyError(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="复制失败信息">
                             <Copy size={16} className="mr-1"/> 复制信息
                           </button>
                           <button onClick={() => handleRetry(row)} className="text-blue-600 hover:text-blue-800 inline-flex items-center transition-colors" title="后台重试">
                             <RefreshCw size={16} className="mr-1"/> 重试
                           </button>
                        </td>
                      </>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3 border-t border-gray-100 bg-white flex items-center justify-between text-sm text-gray-500">
           <div>共 {filteredTasks.length} 条数据</div>
           <select className="border border-gray-300 rounded px-2 py-1 focus:outline-none focus:border-blue-500">
             <option>10 条/页</option>
           </select>
        </div>
      </div>
    );
  };

  // ==========================================
  // 子组件：AI能力中心 - 文本管理模块 (优化必填参数强管控)
  // ==========================================
  const AiTextManagement = ({ showToast }) => {
    // 模拟底层模型字典 (供选择)
    const BASE_MODELS = [
      { id: 'gpt-4o', provider: 'OpenAI' },
      { id: 'claude-3-opus', provider: 'Anthropic' },
      { id: 'qwen-max', provider: 'Alibaba' },
      { id: 'ernie-bot-4', provider: 'Baidu' }
    ];

    // 动态参数树结构 (增加 required 必填标识)
    const TEXT_PARAMETERS = [
      { key: 'messages', label: '消息列表', required: true, children: [
        { key: 'messages.content', label: '内容', required: true, children: [
          { key: 'messages.content.list_value', label: '列表值', children: [
            { key: 'messages.content.list_value.image_url', label: '图片链接', children: [
              { key: 'messages.content.list_value.image_url.url', label: '链接地址' }
            ]},
            { key: 'messages.content.list_value.text', label: '文本' },
            { key: 'messages.content.list_value.type', label: '类型' },
            { key: 'messages.content.list_value.video_url', label: '视频链接', children: [
              { key: 'messages.content.list_value.video_url.url', label: '链接地址' }
            ]}
          ]}
        ]},
        { key: 'messages.role', label: '角色', required: true }
      ]},
      { key: 'model', label: '模型名称', required: true }
    ];

    // 辅助方法：提取所有必填参数的 key，用于初始化默认勾选
    const getRequiredKeys = (params) => {
      let keys = [];
      params.forEach(p => {
         if (p.required) keys.push(p.key);
         if (p.children) keys = keys.concat(getRequiredKeys(p.children));
      });
      return keys;
    };
    const REQUIRED_KEYS = getRequiredKeys(TEXT_PARAMETERS);

    const [tableData, setTableData] = useState([
      { id: 'text/gpt-4o', name: 'GPT-4 Omni (基础版)', baseModel: 'gpt-4o', provider: 'OpenAI', createTime: '2023-11-05 10:00:00', enabledParams: ['model', 'messages', 'messages.role', 'messages.content'] },
      { id: 'text/claude-3', name: 'Claude 3 Opus (长文版)', baseModel: 'claude-3-opus', provider: 'Anthropic', createTime: '2023-11-05 11:30:00', enabledParams: ['model'] },
    ]);

    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    
    // 初始化表单时，默认带上所有必填的参数
    const initialFormState = { id: '', name: '', baseModel: '', provider: '', enabledParams: REQUIRED_KEYS };
    const [formData, setFormData] = useState(initialFormState);
    const [formErrors, setFormErrors] = useState({});

    const handleAdd = () => { 
      setFormData(initialFormState); 
      setFormErrors({}); 
      setIsEditing(false); 
      setIsDrawerOpen(true); 
    };
    
    const handleEdit = (record) => { 
      // 编辑时，确保已有的 enabledParams 中包含所有必填项（防止旧数据脏数据）
      const mergedParams = Array.from(new Set([...record.enabledParams, ...REQUIRED_KEYS]));
      setFormData({ ...record, enabledParams: mergedParams }); 
      setFormErrors({}); 
      setIsEditing(true); 
      setIsDrawerOpen(true); 
    };
    
    const handleDelete = (id) => { 
      if (window.confirm('确定要删除该 AI 能力吗？已关联此能力的应用将会受到影响。')) {
        setTableData(tableData.filter(item => item.id !== id));
        showToast('删除成功', 'success');
      } 
    };

    const handleFormChange = (key, value) => { 
      // 若切换底模，重置参数暴露状态，但必须保留必填项
      if (key === 'baseModel') {
        setFormData({ ...formData, [key]: value, enabledParams: REQUIRED_KEYS });
      } else {
        setFormData({ ...formData, [key]: value }); 
      }
      if (formErrors[key]) setFormErrors({ ...formErrors, [key]: '' }); 
    };

    // 参数开关的触发逻辑 (拦截必填项)
    const handleParamToggle = (paramKey, isRequired) => {
      if (isRequired) return; // 必填项绝对不允许切换

      let newParams = [...formData.enabledParams];
      if (newParams.includes(paramKey)) {
        newParams = newParams.filter(k => k !== paramKey);
      } else {
        newParams.push(paramKey);
      }
      setFormData({ ...formData, enabledParams: newParams });
    };

    const handleSubmit = () => {
      const errors = {};
      if (!formData.name.trim()) errors.name = '请输入能力名称';
      if (!formData.id.trim()) errors.id = '请输入能力ID';
      if (!formData.baseModel) errors.baseModel = '请选择底层模型';

      if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }

      if (isEditing) {
        setTableData(tableData.map(item => item.id === formData.id ? { ...formData, createTime: item.createTime } : item));
        showToast('更新成功', 'success');
      } else {
        if (tableData.find(item => item.id === formData.id)) {
           setFormErrors({ id: '该能力ID已存在' });
           return;
        }
        setTableData([{ ...formData, createTime: new Date().toLocaleString() }, ...tableData]);
        showToast('创建成功', 'success');
      }
      setIsDrawerOpen(false);
    };

    // 递归渲染动态参数树
    const renderParamsTree = (paramsList, depth = 0) => {
      return paramsList.map(item => {
        // 渲染时：如果在已选列表内或是必填项，则表现为开启状态
        const isChecked = formData.enabledParams.includes(item.key) || item.required;
        const displayKey = item.key.split('.').pop();
        
        return (
          <div key={item.key} className="flex flex-col">
            <div 
              className="flex items-center justify-between py-2.5 border-b border-gray-100 hover:bg-blue-50/30 transition-colors" 
              style={{ paddingLeft: `${depth * 28 + 16}px`, paddingRight: '16px' }}
            >
              <div className="flex items-center">
                 {depth > 0 && <div className="w-3 h-3 border-l-2 border-b-2 border-gray-300 mr-2 -mt-2 opacity-50 rounded-bl-sm"></div>}
                 <span className="font-mono text-[13px] font-bold text-indigo-600 mr-3">{displayKey}</span>
                 <span className="text-[13px] text-gray-500 flex items-center">
                   {item.required && <span className="text-red-500 mr-1" title="接口必传项，强制暴露">*</span>}
                   {item.label}
                   {item.required && <span className="ml-2 text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded border border-red-100 font-medium">必传</span>}
                 </span>
              </div>
              <button 
                onClick={() => handleParamToggle(item.key, item.required)}
                disabled={item.required}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none shrink-0 
                  ${isChecked ? 'bg-blue-600' : 'bg-gray-300'} 
                  ${item.required ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
                `}
              >
                <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${isChecked ? 'translate-x-4' : 'translate-x-1'}`} />
              </button>
            </div>
            {item.children && renderParamsTree(item.children, depth + 1)}
          </div>
        );
      });
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6">
          <button className="pb-3 border-b-2 border-blue-600 text-blue-600 font-medium text-sm">文本生成</button>
          <button className="pb-3 border-b-2 border-transparent text-gray-400 font-medium text-sm cursor-not-allowed">生文评测 <span className="text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded ml-1">建设中</span></button>
        </div>

        <div className="px-6 py-4 border-b border-gray-100 flex flex-col gap-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-bold text-gray-800 tracking-wide">文本能力管理</h2>
            <button onClick={handleAdd} className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 flex items-center shadow-sm transition-colors"><Plus size={16} className="mr-1" /> 创建AI能力</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-white relative">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力名称</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI底模</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">供应商</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {tableData.map((row) => (
                <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-mono text-gray-600">{row.id}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500"><span className="px-2 py-1 bg-gray-100 text-gray-600 rounded text-xs font-mono">{row.baseModel}</span></td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.provider}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.createTime}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                     <button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="编辑"><Edit2 size={16}/></button>
                     <button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors" title="删除"><Trash2 size={16}/></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 添加/编辑抽屉 */}
        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end overflow-hidden">
            <div className="absolute inset-0 bg-black/30 transition-opacity backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col transform transition-transform animate-in slide-in-from-right duration-300">
              <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
                <h3 className="text-lg font-bold text-gray-800 flex items-center"><Cpu size={20} className="mr-2 text-blue-600"/>{isEditing ? '编辑文本生成能力' : '创建文本生成能力'}</h3>
                <button onClick={() => setIsDrawerOpen(false)} className="text-gray-400 hover:text-gray-600 bg-gray-50 hover:bg-gray-100 p-1.5 rounded-full transition-colors"><X size={18} /></button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                {/* 1. 基础信息 */}
                <div className="space-y-5">
                  <h4 className="text-sm font-bold text-gray-800 border-l-2 border-blue-600 pl-2">基础信息</h4>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>AI能力名称</label>
                    <input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className={`w-full border ${formErrors.name ? 'border-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all`} placeholder="例如：GPT-4 深度推理版" />
                    {formErrors.name && <p className="text-red-500 text-xs mt-1">{formErrors.name}</p>}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>AI能力ID</label>
                    <input type="text" value={formData.id} disabled={isEditing} onChange={(e) => handleFormChange('id', e.target.value)} className={`w-full border ${formErrors.id ? 'border-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all font-mono ${isEditing ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : ''}`} placeholder="例如：text/gpt-4-turbo" />
                    <p className="text-[11px] text-gray-400 mt-1">需符合模型调用规范，一旦创建不可修改，业务方将通过此ID进行调用。</p>
                    {formErrors.id && <p className="text-red-500 text-xs mt-1">{formErrors.id}</p>}
                  </div>
                </div>

                <hr className="border-gray-100" />

                {/* 2. 底层映射 */}
                <div className="space-y-4">
                  <h4 className="text-sm font-bold text-gray-800 border-l-2 border-blue-600 pl-2">底模与参数映射</h4>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>AI底模选择</label>
                    <select 
                      value={formData.baseModel} 
                      onChange={(e) => {
                         const selected = BASE_MODELS.find(m => m.id === e.target.value);
                         handleFormChange('baseModel', selected.id);
                         handleFormChange('provider', selected.provider);
                      }} 
                      className={`w-full border ${formErrors.baseModel ? 'border-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-white`}
                    >
                      <option value="" disabled>请选择真实的底层大模型...</option>
                      {BASE_MODELS.map(m => <option key={m.id} value={m.id}>{m.id} (提供商: {m.provider})</option>)}
                    </select>
                    {formErrors.baseModel && <p className="text-red-500 text-xs mt-1">{formErrors.baseModel}</p>}
                  </div>

                  {/* 动态参数表单区 */}
                  {formData.baseModel && (
                    <div className="mt-6 border border-gray-200 rounded-lg overflow-hidden animate-in fade-in slide-in-from-top-4 duration-300">
                       <div className="bg-gray-50 px-4 py-3 border-b border-gray-200 flex justify-between items-center">
                         <span className="text-sm font-bold text-gray-700">开放参数配置</span>
                         <span className="text-xs text-gray-500">已勾选暴露: <span className="font-bold text-blue-600">{formData.enabledParams.length}</span> 项</span>
                       </div>
                       <div className="bg-white max-h-[300px] overflow-y-auto pb-2">
                         {/* 递归渲染嵌套参数树 */}
                         {renderParamsTree(TEXT_PARAMETERS)}
                       </div>
                    </div>
                  )}

                </div>
              </div>
              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end space-x-3 shrink-0">
                <button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-white transition-colors">取消</button>
                <button onClick={handleSubmit} className="px-6 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 transition-colors shadow-sm">确定</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：AI能力中心 - 生图管理模块 (新增)
  // ==========================================
  const AiImageManagement = ({ showToast }) => {
    const BASE_MODELS = [
      { id: 'midjourney-v6', provider: 'Midjourney' },
      { id: 'dall-e-3', provider: 'OpenAI' },
      { id: 'stable-diffusion-xl', provider: 'Stability AI' }
    ];

    const IMAGE_PARAMETERS = [
      { key: 'image', label: '参考图片', children: [
        { key: 'image.list_value', label: '图片列表(URLs)' }
      ]},
      { key: 'model', label: '模型名称', required: true },
      { key: 'prompt', label: '提示词', required: true },
      { key: 'sequential_image_generation', label: '启用连续生成' },
      { key: 'sequential_image_generation_options', label: '连续生成配置', children: [
        { key: 'sequential_image_generation_options.max_images', label: '最大生成数量' }
      ]},
      { key: 'size', label: '图片尺寸' },
      { key: 'watermark', label: '启用水印' }
    ];

    const getRequiredKeys = (params) => {
      let keys = [];
      params.forEach(p => {
         if (p.required) keys.push(p.key);
         if (p.children) keys = keys.concat(getRequiredKeys(p.children));
      });
      return keys;
    };
    const REQUIRED_KEYS = getRequiredKeys(IMAGE_PARAMETERS);

    const [tableData, setTableData] = useState([
      { id: 'img/midjourney-v6', name: '高级商品图生成', baseModel: 'midjourney-v6', provider: 'Midjourney', createTime: '2023-11-06 09:12:00', enabledParams: ['model', 'prompt', 'size', 'image', 'image.list_value'] },
      { id: 'img/dalle-3', name: '基础插画绘制', baseModel: 'dall-e-3', provider: 'OpenAI', createTime: '2023-11-06 10:45:00', enabledParams: ['model', 'prompt', 'size'] },
    ]);

    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    
    const initialFormState = { id: '', name: '', baseModel: '', provider: '', enabledParams: REQUIRED_KEYS };
    const [formData, setFormData] = useState(initialFormState);
    const [formErrors, setFormErrors] = useState({});

    const handleAdd = () => { setFormData(initialFormState); setFormErrors({}); setIsEditing(false); setIsDrawerOpen(true); };
    const handleEdit = (record) => { 
      const mergedParams = Array.from(new Set([...record.enabledParams, ...REQUIRED_KEYS]));
      setFormData({ ...record, enabledParams: mergedParams }); 
      setFormErrors({}); setIsEditing(true); setIsDrawerOpen(true); 
    };
    const handleDelete = (id) => { 
      if (window.confirm('确定要删除该生图能力吗？')) {
        setTableData(tableData.filter(item => item.id !== id)); showToast('删除成功');
      } 
    };

    const handleFormChange = (key, value) => { 
      if (key === 'baseModel') setFormData({ ...formData, [key]: value, enabledParams: REQUIRED_KEYS });
      else setFormData({ ...formData, [key]: value }); 
      if (formErrors[key]) setFormErrors({ ...formErrors, [key]: '' }); 
    };

    const handleParamToggle = (paramKey, isRequired) => {
      if (isRequired) return;
      let newParams = [...formData.enabledParams];
      if (newParams.includes(paramKey)) newParams = newParams.filter(k => k !== paramKey);
      else newParams.push(paramKey);
      setFormData({ ...formData, enabledParams: newParams });
    };

    const handleSubmit = () => {
      const errors = {};
      if (!formData.name.trim()) errors.name = '请输入能力名称';
      if (!formData.id.trim()) errors.id = '请输入能力ID';
      if (!formData.baseModel) errors.baseModel = '请选择底层模型';
      if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }

      if (isEditing) {
        setTableData(tableData.map(item => item.id === formData.id ? { ...formData, createTime: item.createTime } : item));
        showToast('更新成功');
      } else {
        if (tableData.find(item => item.id === formData.id)) { setFormErrors({ id: '该能力ID已存在' }); return; }
        setTableData([{ ...formData, createTime: new Date().toLocaleString() }, ...tableData]);
        showToast('创建成功');
      }
      setIsDrawerOpen(false);
    };

    const renderParamsTree = (paramsList, depth = 0) => {
      return paramsList.map(item => {
        const isChecked = formData.enabledParams.includes(item.key) || item.required;
        const displayKey = item.key.split('.').pop();
        return (
          <div key={item.key} className="flex flex-col">
            <div className="flex items-center justify-between py-2.5 border-b border-gray-100 hover:bg-purple-50/30 transition-colors" style={{ paddingLeft: `${depth * 28 + 16}px`, paddingRight: '16px' }}>
              <div className="flex items-center">
                 {depth > 0 && <div className="w-3 h-3 border-l-2 border-b-2 border-gray-300 mr-2 -mt-2 opacity-50 rounded-bl-sm"></div>}
                 <span className="font-mono text-[13px] font-bold text-purple-600 mr-3">{displayKey}</span>
                 <span className="text-[13px] text-gray-500 flex items-center">
                   {item.required && <span className="text-red-500 mr-1">*</span>}{item.label}
                   {item.required && <span className="ml-2 text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded border border-red-100 font-medium">必传</span>}
                 </span>
              </div>
              <button onClick={() => handleParamToggle(item.key, item.required)} disabled={item.required} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ${isChecked ? 'bg-purple-600' : 'bg-gray-300'} ${item.required ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}>
                <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${isChecked ? 'translate-x-4' : 'translate-x-1'}`} />
              </button>
            </div>
            {item.children && renderParamsTree(item.children, depth + 1)}
          </div>
        );
      });
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6"><button className="pb-3 border-b-2 border-purple-600 text-purple-600 font-medium text-sm">图片生成</button></div>
        <div className="px-6 py-4 border-b border-gray-100 flex flex-col gap-4">
          <div className="flex justify-between items-center"><h2 className="text-lg font-bold text-gray-800 tracking-wide">生图能力管理</h2><button onClick={handleAdd} className="px-4 py-2 bg-purple-600 text-white rounded-md text-sm hover:bg-purple-700 flex items-center shadow-sm"><Plus size={16} className="mr-1" /> 创建生图能力</button></div>
        </div>
        <div className="flex-1 overflow-auto bg-white relative">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力名称</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI底模</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">供应商</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {tableData.map((row) => (
                <tr key={row.id} className="hover:bg-purple-50/50">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-mono text-gray-600">{row.id}</td><td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.name}</td><td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500"><span className="px-2 py-1 bg-gray-100 text-gray-600 rounded text-xs font-mono">{row.baseModel}</span></td><td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{row.provider}</td><td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.createTime}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3"><button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-purple-600"><Edit2 size={16}/></button><button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600"><Trash2 size={16}/></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end overflow-hidden">
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
              <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between"><h3 className="text-lg font-bold text-gray-800 flex items-center"><ImageIcon size={20} className="mr-2 text-purple-600"/>{isEditing ? '编辑生图能力' : '创建生图能力'}</h3><button onClick={() => setIsDrawerOpen(false)} className="text-gray-400 hover:text-gray-600 bg-gray-50 p-1.5 rounded-full"><X size={18} /></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                <div className="space-y-5"><h4 className="text-sm font-bold border-l-2 border-purple-600 pl-2">基础信息</h4>
                  <div><label className="block text-sm font-medium mb-1"><span className="text-red-500 mr-1">*</span>AI能力名称</label><input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className={`w-full border ${formErrors.name?'border-red-500':'border-gray-300'} rounded-md px-3 py-2 text-sm outline-none focus:border-purple-500`} placeholder="例如：通用电商底图生成" />{formErrors.name && <p className="text-red-500 text-xs mt-1">{formErrors.name}</p>}</div>
                  <div><label className="block text-sm font-medium mb-1"><span className="text-red-500 mr-1">*</span>AI能力ID</label><input type="text" value={formData.id} disabled={isEditing} onChange={(e) => handleFormChange('id', e.target.value)} className={`w-full border ${formErrors.id?'border-red-500':'border-gray-300'} rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-purple-500 ${isEditing?'bg-gray-50 text-gray-400':''}`} placeholder="例如：img/midjourney-v6" />{formErrors.id && <p className="text-red-500 text-xs mt-1">{formErrors.id}</p>}</div>
                </div>
                <hr className="border-gray-100" />
                <div className="space-y-4"><h4 className="text-sm font-bold border-l-2 border-purple-600 pl-2">底模与参数映射</h4>
                  <div><select value={formData.baseModel} onChange={(e) => { const s = BASE_MODELS.find(m => m.id === e.target.value); handleFormChange('baseModel', s.id); handleFormChange('provider', s.provider); }} className={`w-full border ${formErrors.baseModel?'border-red-500':'border-gray-300'} rounded-md px-3 py-2 text-sm outline-none focus:border-purple-500`}><option value="" disabled>请选择生图底层大模型...</option>{BASE_MODELS.map(m => <option key={m.id} value={m.id}>{m.id} ({m.provider})</option>)}</select>{formErrors.baseModel && <p className="text-red-500 text-xs mt-1">{formErrors.baseModel}</p>}</div>
                  {formData.baseModel && (
                    <div className="mt-6 border border-gray-200 rounded-lg animate-in fade-in">
                       <div className="bg-gray-50 px-4 py-3 border-b flex justify-between"><span className="text-sm font-bold text-gray-700">开放参数配置</span><span className="text-xs">已勾选: <span className="font-bold text-purple-600">{formData.enabledParams.length}</span> 项</span></div>
                       <div className="bg-white max-h-[300px] overflow-y-auto pb-2">{renderParamsTree(IMAGE_PARAMETERS)}</div>
                    </div>
                  )}
                </div>
              </div>
              <div className="px-6 py-4 border-t flex justify-end space-x-3"><button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border rounded-md text-sm">取消</button><button onClick={handleSubmit} className="px-6 py-2 bg-purple-600 text-white rounded-md text-sm">确定</button></div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：AI能力中心 - 音频管理模块 (新增)
  // ==========================================
  const AiAudioManagement = ({ showToast }) => {
    const BASE_MODELS = [
      { id: 'tts-1', provider: 'OpenAI' },
      { id: 'tts-1-hd', provider: 'OpenAI' },
      { id: 'elevenlabs-v2', provider: 'ElevenLabs' }
    ];

    const AUDIO_PARAMETERS = [
      { key: 'input', label: '要转化的文本内容', required: true },
      { key: 'model', label: '模型名称', required: true },
      { key: 'response_format', label: '音频返回格式' },
      { key: 'speed', label: '语速' },
      { key: 'voice', label: '发音人音色' }
    ];

    const getRequiredKeys = (params) => {
      let keys = [];
      params.forEach(p => { if (p.required) keys.push(p.key); if (p.children) keys = keys.concat(getRequiredKeys(p.children)); });
      return keys;
    };
    const REQUIRED_KEYS = getRequiredKeys(AUDIO_PARAMETERS);

    const [tableData, setTableData] = useState([
      { id: 'audio/tts-1', name: '标准语音播报', baseModel: 'tts-1', provider: 'OpenAI', createTime: '2023-11-06 14:00:00', enabledParams: ['model', 'input', 'voice'] }
    ]);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const initialFormState = { id: '', name: '', baseModel: '', provider: '', enabledParams: REQUIRED_KEYS };
    const [formData, setFormData] = useState(initialFormState);
    const [formErrors, setFormErrors] = useState({});

    const handleAdd = () => { setFormData(initialFormState); setFormErrors({}); setIsEditing(false); setIsDrawerOpen(true); };
    const handleEdit = (record) => { setFormData({ ...record, enabledParams: Array.from(new Set([...record.enabledParams, ...REQUIRED_KEYS])) }); setFormErrors({}); setIsEditing(true); setIsDrawerOpen(true); };
    const handleDelete = (id) => { if (window.confirm('确定要删除该音频能力吗？')) { setTableData(tableData.filter(item => item.id !== id)); showToast('删除成功'); } };
    const handleFormChange = (key, value) => { if (key === 'baseModel') setFormData({ ...formData, [key]: value, enabledParams: REQUIRED_KEYS }); else setFormData({ ...formData, [key]: value }); if (formErrors[key]) setFormErrors({ ...formErrors, [key]: '' }); };
    
    const handleParamToggle = (paramKey, isRequired) => {
      if (isRequired) return;
      let newParams = [...formData.enabledParams];
      if (newParams.includes(paramKey)) newParams = newParams.filter(k => k !== paramKey);
      else newParams.push(paramKey);
      setFormData({ ...formData, enabledParams: newParams });
    };

    const handleSubmit = () => {
      const errors = {};
      if (!formData.name.trim()) errors.name = '必填'; if (!formData.id.trim()) errors.id = '必填'; if (!formData.baseModel) errors.baseModel = '必填';
      if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }
      if (isEditing) setTableData(tableData.map(item => item.id === formData.id ? { ...formData, createTime: item.createTime } : item));
      else { if (tableData.find(item => item.id === formData.id)) { setFormErrors({ id: 'ID已存在' }); return; } setTableData([{ ...formData, createTime: new Date().toLocaleString() }, ...tableData]); }
      setIsDrawerOpen(false); showToast(isEditing ? '更新成功' : '创建成功');
    };

    const renderParamsTree = (paramsList, depth = 0) => {
      return paramsList.map(item => {
        const isChecked = formData.enabledParams.includes(item.key) || item.required;
        const displayKey = item.key.split('.').pop();
        return (
          <div key={item.key} className="flex flex-col">
            <div className="flex justify-between py-2.5 border-b hover:bg-emerald-50/30" style={{ paddingLeft: `${depth * 28 + 16}px`, paddingRight: '16px' }}>
              <div className="flex items-center">{depth > 0 && <div className="w-3 h-3 border-l-2 border-b-2 mr-2 -mt-2 opacity-50 rounded-bl-sm"></div>}<span className="font-mono text-[13px] font-bold text-emerald-600 mr-3">{displayKey}</span><span className="text-[13px] text-gray-500">{item.required && <span className="text-red-500 mr-1">*</span>}{item.label}{item.required && <span className="ml-2 text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded border border-red-100">必传</span>}</span></div>
              <button onClick={() => handleParamToggle(item.key, item.required)} disabled={item.required} className={`relative inline-flex h-5 w-9 rounded-full ${isChecked ? 'bg-emerald-600' : 'bg-gray-300'} ${item.required ? 'opacity-40 cursor-not-allowed' : ''}`}><span className={`inline-block h-3.5 w-3.5 bg-white rounded-full ${isChecked ? 'translate-x-4' : 'translate-x-1'}`} /></button>
            </div>
            {item.children && renderParamsTree(item.children, depth + 1)}
          </div>
        );
      });
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b flex space-x-6"><button className="pb-3 border-b-2 border-emerald-600 text-emerald-600 font-medium text-sm">音频生成</button></div>
        <div className="px-6 py-4 border-b flex justify-between"><h2 className="text-lg font-bold">音频能力管理</h2><button onClick={handleAdd} className="px-4 py-2 bg-emerald-600 text-white rounded-md text-sm hover:bg-emerald-700 flex items-center"><Plus size={16} className="mr-1" /> 创建音频能力</button></div>
        <div className="flex-1 overflow-auto">
          <table className="min-w-full divide-y">
            <thead className="bg-gray-50 sticky top-0"><tr><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力ID</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">AI能力名称</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">底模</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">供应商</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th></tr></thead>
            <tbody className="divide-y">{tableData.map(row => ( <tr key={row.id} className="hover:bg-emerald-50/50"><td className="px-6 py-4 font-mono text-sm">{row.id}</td><td className="px-6 py-4 text-sm font-medium">{row.name}</td><td className="px-6 py-4 text-sm font-mono"><span className="bg-gray-100 px-2 py-1 rounded">{row.baseModel}</span></td><td className="px-6 py-4 text-sm text-gray-500">{row.provider}</td><td className="px-6 py-4 text-sm text-gray-400">{row.createTime}</td><td className="px-6 py-4 text-sm space-x-3"><button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-emerald-600"><Edit2 size={16}/></button><button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600"><Trash2 size={16}/></button></td></tr> ))}</tbody>
          </table>
        </div>
        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end"><div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col"><div className="px-6 py-5 border-b flex justify-between"><h3 className="text-lg font-bold flex items-center"><Cpu size={20} className="mr-2 text-emerald-600"/>{isEditing ? '编辑' : '创建'}</h3><button onClick={() => setIsDrawerOpen(false)}><X size={18} /></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-8"><div className="space-y-5"><h4 className="text-sm font-bold border-l-2 border-emerald-600 pl-2">基础信息</h4>
                  <input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm focus:border-emerald-500 outline-none" placeholder="能力名称" />
                  <input type="text" value={formData.id} disabled={isEditing} onChange={(e) => handleFormChange('id', e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-emerald-500" placeholder="例如：audio/tts-1" />
                </div>
                <hr />
                <div className="space-y-4"><h4 className="text-sm font-bold border-l-2 border-emerald-600 pl-2">底模与映射</h4>
                  <select value={formData.baseModel} onChange={(e) => { const s = BASE_MODELS.find(m => m.id === e.target.value); handleFormChange('baseModel', s.id); handleFormChange('provider', s.provider); }} className="w-full border rounded-md px-3 py-2 text-sm focus:border-emerald-500 outline-none bg-white"><option value="" disabled>请选择...</option>{BASE_MODELS.map(m => <option key={m.id} value={m.id}>{m.id}</option>)}</select>
                  {formData.baseModel && (<div className="mt-6 border rounded-lg"><div className="bg-gray-50 px-4 py-3 border-b flex justify-between"><span className="text-sm font-bold">开放参数</span><span className="text-xs">已暴露 <span className="font-bold text-emerald-600">{formData.enabledParams.length}</span> 项</span></div><div className="max-h-[300px] overflow-y-auto">{renderParamsTree(AUDIO_PARAMETERS)}</div></div>)}
                </div>
              </div>
              <div className="px-6 py-4 border-t flex justify-end space-x-3"><button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border rounded-md text-sm">取消</button><button onClick={handleSubmit} className="px-6 py-2 bg-emerald-600 text-white rounded-md text-sm">确定</button></div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：AI能力中心 - 视频管理模块 (新增)
  // ==========================================
  const AiVideoManagement = ({ showToast }) => {
    const BASE_MODELS = [
      { id: 'sora', provider: 'OpenAI' },
      { id: 'runway-gen2', provider: 'Runway' },
      { id: 'pika-v1', provider: 'Pika Labs' }
    ];

    const VIDEO_PARAMETERS = [
      { key: 'duration', label: '视频时长' },
      { key: 'image', label: '首尾帧参考图' },
      { key: 'model', label: '模型名称', required: true },
      { key: 'prompt', label: '提示词', required: true },
      { key: 'resolution', label: '分辨率' }
    ];

    const getRequiredKeys = (params) => { let keys = []; params.forEach(p => { if (p.required) keys.push(p.key); if (p.children) keys = keys.concat(getRequiredKeys(p.children)); }); return keys; };
    const REQUIRED_KEYS = getRequiredKeys(VIDEO_PARAMETERS);

    const [tableData, setTableData] = useState([]);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const initialFormState = { id: '', name: '', baseModel: '', provider: '', enabledParams: REQUIRED_KEYS };
    const [formData, setFormData] = useState(initialFormState);

    const handleAdd = () => { setFormData(initialFormState); setIsEditing(false); setIsDrawerOpen(true); };
    const handleEdit = (record) => { setFormData({ ...record, enabledParams: Array.from(new Set([...record.enabledParams, ...REQUIRED_KEYS])) }); setIsEditing(true); setIsDrawerOpen(true); };
    const handleDelete = (id) => { if (window.confirm('确定要删除该视频能力吗？')) { setTableData(tableData.filter(item => item.id !== id)); showToast('删除成功'); } };
    const handleFormChange = (key, value) => { if (key === 'baseModel') setFormData({ ...formData, [key]: value, enabledParams: REQUIRED_KEYS }); else setFormData({ ...formData, [key]: value }); };
    
    const handleParamToggle = (paramKey, isRequired) => {
      if (isRequired) return;
      let newParams = [...formData.enabledParams];
      if (newParams.includes(paramKey)) newParams = newParams.filter(k => k !== paramKey);
      else newParams.push(paramKey);
      setFormData({ ...formData, enabledParams: newParams });
    };

    const handleSubmit = () => {
      if (!formData.name || !formData.id || !formData.baseModel) return alert('请填写必填项');
      if (isEditing) setTableData(tableData.map(item => item.id === formData.id ? { ...formData, createTime: item.createTime } : item));
      else setTableData([{ ...formData, createTime: new Date().toLocaleString() }, ...tableData]);
      setIsDrawerOpen(false); showToast(isEditing ? '更新成功' : '创建成功');
    };

    const renderParamsTree = (paramsList, depth = 0) => {
      return paramsList.map(item => {
        const isChecked = formData.enabledParams.includes(item.key) || item.required;
        const displayKey = item.key.split('.').pop();
        return (
          <div key={item.key} className="flex flex-col">
            <div className="flex justify-between py-2.5 border-b hover:bg-orange-50/30" style={{ paddingLeft: `${depth * 28 + 16}px`, paddingRight: '16px' }}>
              <div className="flex items-center">{depth > 0 && <div className="w-3 h-3 border-l-2 border-b-2 mr-2 -mt-2 opacity-50 rounded-bl-sm"></div>}<span className="font-mono text-[13px] font-bold text-orange-600 mr-3">{displayKey}</span><span className="text-[13px] text-gray-500">{item.required && <span className="text-red-500 mr-1">*</span>}{item.label}{item.required && <span className="ml-2 text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded border border-red-100">必传</span>}</span></div>
              <button onClick={() => handleParamToggle(item.key, item.required)} disabled={item.required} className={`relative inline-flex h-5 w-9 rounded-full ${isChecked ? 'bg-orange-500' : 'bg-gray-300'} ${item.required ? 'opacity-40 cursor-not-allowed' : ''}`}><span className={`inline-block h-3.5 w-3.5 bg-white rounded-full ${isChecked ? 'translate-x-4' : 'translate-x-1'}`} /></button>
            </div>
            {item.children && renderParamsTree(item.children, depth + 1)}
          </div>
        );
      });
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b flex space-x-6"><button className="pb-3 border-b-2 border-orange-500 text-orange-500 font-medium text-sm">视频生成</button></div>
        <div className="px-6 py-4 border-b flex justify-between"><h2 className="text-lg font-bold">视频能力管理</h2><button onClick={handleAdd} className="px-4 py-2 bg-orange-500 text-white rounded-md text-sm flex items-center"><Plus size={16} className="mr-1" /> 创建视频能力</button></div>
        <div className="flex-1 overflow-auto">
          <table className="min-w-full divide-y">
            <thead className="bg-gray-50 sticky top-0"><tr><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">ID</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">名称</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">底模</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">供应商</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th></tr></thead>
            <tbody className="divide-y">{tableData.length === 0 ? <tr><td colSpan="6" className="py-10 text-center text-gray-400">暂无数据</td></tr> : tableData.map(row => ( <tr key={row.id} className="hover:bg-orange-50/50"><td className="px-6 py-4 font-mono text-sm">{row.id}</td><td className="px-6 py-4 text-sm font-medium">{row.name}</td><td className="px-6 py-4 text-sm font-mono"><span className="bg-gray-100 px-2 py-1 rounded">{row.baseModel}</span></td><td className="px-6 py-4 text-sm text-gray-500">{row.provider}</td><td className="px-6 py-4 text-sm text-gray-400">{row.createTime}</td><td className="px-6 py-4 text-sm space-x-3"><button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-orange-500"><Edit2 size={16}/></button><button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600"><Trash2 size={16}/></button></td></tr> ))}</tbody>
          </table>
        </div>
        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end"><div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col"><div className="px-6 py-5 border-b flex justify-between"><h3 className="text-lg font-bold flex items-center"><Cpu size={20} className="mr-2 text-orange-500"/>{isEditing ? '编辑' : '创建'}</h3><button onClick={() => setIsDrawerOpen(false)}><X size={18} /></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-8"><div className="space-y-5"><h4 className="text-sm font-bold border-l-2 border-orange-500 pl-2">基础信息</h4>
                  <input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm focus:border-orange-500 outline-none" placeholder="名称" />
                  <input type="text" value={formData.id} disabled={isEditing} onChange={(e) => handleFormChange('id', e.target.value)} className="w-full border rounded-md px-3 py-2 text-sm font-mono outline-none focus:border-orange-500" placeholder="例如：video/sora-1" />
                </div>
                <hr />
                <div className="space-y-4"><h4 className="text-sm font-bold border-l-2 border-orange-500 pl-2">底模与映射</h4>
                  <select value={formData.baseModel} onChange={(e) => { const s = BASE_MODELS.find(m => m.id === e.target.value); handleFormChange('baseModel', s.id); handleFormChange('provider', s.provider); }} className="w-full border rounded-md px-3 py-2 text-sm focus:border-orange-500 outline-none bg-white"><option value="" disabled>请选择...</option>{BASE_MODELS.map(m => <option key={m.id} value={m.id}>{m.id}</option>)}</select>
                  {formData.baseModel && (<div className="mt-6 border rounded-lg"><div className="bg-gray-50 px-4 py-3 border-b flex justify-between"><span className="text-sm font-bold">开放参数</span></div><div className="max-h-[300px] overflow-y-auto">{renderParamsTree(VIDEO_PARAMETERS)}</div></div>)}
                </div>
              </div>
              <div className="px-6 py-4 border-t flex justify-end space-x-3"><button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border rounded-md text-sm">取消</button><button onClick={handleSubmit} className="px-6 py-2 bg-orange-500 text-white rounded-md text-sm">确定</button></div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：AI能力中心 - 预设管理模块 (新增)
  // ==========================================
  const AiPresetManagement = ({ showToast }) => {
    const [tableData, setTableData] = useState([
      { id: 'p1', name: '专业资深文案专家', content: '你是一位拥有10年经验的资深营销文案专家，擅长撰写具有极强转化率和传播性的爆款文案。', createTime: '2023-11-06 09:00:00' },
      { id: 'p2', name: '二次元风格画师', content: '你是一个精通日系二次元动漫风格的插画师，你的画风色彩鲜艳、光影通透、人物具有极强的表现力。', createTime: '2023-11-06 10:15:00' },
      { id: 'p3', name: '影视级镜头语言指导', content: '你是一位好莱坞级别的摄影指导，精通各类镜头推拉摇移、灯光布置（如伦勃朗光、赛博朋克霓虹光），请输出专业的画面描述。', createTime: '2023-11-06 11:30:00' },
    ]);

    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    
    const initialFormState = { id: '', name: '', content: '' };
    const [formData, setFormData] = useState(initialFormState);
    const [formErrors, setFormErrors] = useState({});

    const handleAdd = () => { setFormData(initialFormState); setFormErrors({}); setIsEditing(false); setIsDrawerOpen(true); };
    const handleEdit = (record) => { setFormData({ ...record }); setFormErrors({}); setIsEditing(true); setIsDrawerOpen(true); };
    
    const handleDelete = (id) => { 
      if (window.confirm('确定要删除该提示词预设吗？')) {
        setTableData(tableData.filter(item => item.id !== id));
        showToast('删除成功', 'success');
      } 
    };

    const handleFormChange = (key, value) => { 
      setFormData({ ...formData, [key]: value }); 
      if (formErrors[key]) setFormErrors({ ...formErrors, [key]: '' }); 
    };

    const handleSubmit = () => {
      const errors = {};
      if (!formData.name.trim()) errors.name = '请输入预设名称';
      if (!formData.content.trim()) errors.content = '请输入预设内容';
      if (Object.keys(errors).length > 0) { setFormErrors(errors); return; }

      if (isEditing) {
        setTableData(tableData.map(item => item.id === formData.id ? { ...formData, createTime: item.createTime } : item));
        showToast('更新预设成功', 'success');
      } else {
        setTableData([{ ...formData, id: `p_${Date.now()}`, createTime: new Date().toLocaleString() }, ...tableData]);
        showToast('创建预设成功', 'success');
      }
      setIsDrawerOpen(false);
    };

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6">
          <button className="pb-3 border-b-2 border-blue-600 text-blue-600 font-medium text-sm">提示词预设</button>
        </div>

        <div className="px-6 py-4 border-b border-gray-100 flex flex-col gap-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-bold text-gray-800 tracking-wide">资产管理 - 预设管理</h2>
            <button onClick={handleAdd} className="px-4 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 flex items-center shadow-sm transition-colors"><Plus size={16} className="mr-1" /> 新增预设</button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-white relative">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">预设名称</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">预设内容</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">创建时间</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
              {tableData.map((row) => (
                <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{row.name}</td>
                  <td className="px-6 py-4 text-sm text-gray-500 max-w-[400px] truncate" title={row.content}>{row.content}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">{row.createTime}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-left space-x-3">
                     <button onClick={() => handleEdit(row)} className="text-gray-500 hover:text-blue-600 inline-flex items-center transition-colors" title="编辑"><Edit2 size={16}/></button>
                     <button onClick={() => handleDelete(row.id)} className="text-gray-500 hover:text-red-600 inline-flex items-center transition-colors" title="删除"><Trash2 size={16}/></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 添加/编辑抽屉 */}
        {isDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end overflow-hidden">
            <div className="absolute inset-0 bg-black/30 transition-opacity backdrop-blur-sm" onClick={() => setIsDrawerOpen(false)}></div>
            <div className="relative w-[500px] bg-white h-full shadow-2xl flex flex-col transform transition-transform animate-in slide-in-from-right duration-300">
              <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-white shrink-0">
                <h3 className="text-lg font-bold text-gray-800">{isEditing ? '编辑提示词预设' : '新增提示词预设'}</h3>
                <button onClick={() => setIsDrawerOpen(false)} className="text-gray-400 hover:text-gray-600 bg-gray-50 hover:bg-gray-100 p-1.5 rounded-full transition-colors"><X size={18} /></button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>预设名称</label>
                  <input type="text" value={formData.name} onChange={(e) => handleFormChange('name', e.target.value)} className={`w-full border ${formErrors.name ? 'border-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all`} placeholder="例如：资深文案专家" />
                  {formErrors.name && <p className="text-red-500 text-xs mt-1">{formErrors.name}</p>}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1"><span className="text-red-500 mr-1">*</span>预设内容</label>
                  <textarea rows={10} value={formData.content} onChange={(e) => handleFormChange('content', e.target.value)} className={`w-full border ${formErrors.content ? 'border-red-500' : 'border-gray-300'} rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 transition-all leading-relaxed`} placeholder="输入完整的 Prompt 预设内容..." />
                  {formErrors.content && <p className="text-red-500 text-xs mt-1">{formErrors.content}</p>}
                  <p className="text-xs text-gray-400 mt-2">提示：配置好的预设将在应用管理的“提示词引擎配置”中供业务方调用。</p>
                </div>
              </div>
              
              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end space-x-3 shrink-0">
                <button onClick={() => setIsDrawerOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-white transition-colors">取消</button>
                <button onClick={handleSubmit} className="px-6 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 transition-colors shadow-sm">保存</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==========================================
  // 子组件：模型管理模块 (新增适配参考图)
  // ==========================================
  const ModelManagement = ({ showToast }) => {
    const [activeTab, setActiveTab] = useState('config'); // 'available', 'config', 'channel'

    // 模拟数据：渠道
    const [channels, setChannels] = useState([
      { id: 4, name: 'HG-Oneapi中转', provider: 'OpenAI', status: 'enabled', priority: 1 },
      { id: 3, name: 'huggingface', provider: 'Invalid provider', status: 'enabled', priority: 1 },
      { id: 2, name: 'openrouter中转', provider: 'OpenAI', status: 'enabled', priority: 1 },
      { id: 1, name: '自己的key', provider: '阿里云', status: 'enabled', priority: 1 },
    ]);

    // 模拟数据：模型
    const [models, setModels] = useState([
      { id: 'gpt-4o-mini', type: '语言模型', enabled: true, tags: ['128k', '视觉', '工具调用'], cost: '0积分 / 1K Tokens' },
      { id: 'gpt-4o', type: '语言模型', enabled: false, tags: ['128k', '视觉', '工具调用'], cost: '0积分 / 1K Tokens' },
      { id: 'o3-mini', type: '语言模型', enabled: false, tags: ['200k', '工具调用'], cost: '0积分 / 1K Tokens' },
      { id: 'o1-mini', type: '语言模型', enabled: false, tags: ['128k'], cost: '0积分 / 1K Tokens' },
      { id: 'o1', type: '语言模型', enabled: false, tags: ['195k', '视觉'], cost: '0积分 / 1K Tokens' },
      { id: 'o1-preview', type: '语言模型', enabled: false, tags: ['128k'], cost: '0积分 / 1K Tokens' },
      { id: 'gpt-3.5-turbo', type: '语言模型', enabled: true, tags: ['16k', '工具调用'], cost: '0积分 / 1K Tokens' },
    ]);

    // === 抽屉控制状态 ===
    const [isChannelDrawerOpen, setIsChannelDrawerOpen] = useState(false);
    const [isConfigDrawerOpen, setIsConfigDrawerOpen] = useState(false);

    return (
      <div className="h-full flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden relative">
        {/* 顶部 Tab 栏 */}
        <div className="px-6 pt-3 border-b border-gray-100 bg-gray-50 flex space-x-6">
          <button onClick={() => setActiveTab('available')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'available' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>可用模型</button>
          <button onClick={() => setActiveTab('config')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'config' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>模型配置</button>
          <button onClick={() => setActiveTab('channel')} className={`pb-3 border-b-2 font-medium text-sm transition-colors ${activeTab === 'channel' ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>模型渠道</button>
          <button className="pb-3 border-b-2 border-transparent text-gray-400 font-medium text-sm cursor-not-allowed">调用日志 <span className="text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded ml-1">建设中</span></button>
        </div>

        {/* --- 视图：可用模型 (纯展示) --- */}
        {activeTab === 'available' && (
          <>
            <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap gap-4 items-center">
              <div className="flex items-center"><span className="text-sm text-gray-600 mr-2">模型提供商</span><select className="border border-gray-300 rounded px-3 py-1.5 text-sm bg-white min-w-[120px]"><option>全部</option></select></div>
              <div className="flex items-center"><span className="text-sm text-gray-600 mr-2">模型类型</span><select className="border border-gray-300 rounded px-3 py-1.5 text-sm bg-white min-w-[120px]"><option>全部</option></select></div>
              <div className="relative ml-auto"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={14} /></span><input type="text" placeholder="根据模型名搜索" className="pl-8 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-64 bg-gray-50 focus:bg-white focus:outline-none focus:border-blue-500" /></div>
            </div>
            <div className="flex-1 overflow-auto bg-white">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50/50 sticky top-0 z-10">
                  <tr><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">模型名</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">模型类型</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">模型计费</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {models.map(m => (
                    <tr key={m.id} className="hover:bg-blue-50/30">
                      <td className="px-6 py-4 flex items-center text-sm text-gray-800"><Database size={16} className="mr-3 text-gray-400" />{m.id}</td>
                      <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-1 bg-blue-50 text-blue-600 rounded text-xs">{m.type}</span></td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 font-mono">{m.cost}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* --- 视图：模型配置 --- */}
        {activeTab === 'config' && (
          <>
            <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap gap-4 items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="flex items-center"><span className="text-sm text-gray-600 mr-2">模型提供商</span><select className="border border-gray-300 rounded px-3 py-1.5 text-sm bg-white min-w-[120px]"><option>全部</option></select></div>
                <div className="flex items-center"><span className="text-sm text-gray-600 mr-2">模型类型</span><select className="border border-gray-300 rounded px-3 py-1.5 text-sm bg-white min-w-[120px]"><option>全部</option></select></div>
                <div className="relative"><span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400"><Search size={14} /></span><input type="text" placeholder="根据模型名搜索" className="pl-8 pr-3 py-1.5 border border-gray-300 rounded-md text-sm w-48 bg-gray-50 focus:bg-white focus:outline-none" /></div>
              </div>
              <div className="flex items-center space-x-3">
                 <button className="px-4 py-1.5 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50">默认模型</button>
                 <button className="px-4 py-1.5 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50">配置文件</button>
                 <button onClick={() => setIsConfigDrawerOpen(true)} className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 shadow-sm">新增模型</button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-white">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50/50 sticky top-0 z-10">
                  <tr><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">模型ID</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">模型类型</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">启用({models.filter(m=>m.enabled).length})</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">操作</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {models.map(m => (
                    <tr key={m.id} className="hover:bg-blue-50/30">
                      <td className="px-6 py-4">
                        <div className="flex items-center text-sm font-bold text-gray-800 mb-1.5"><Database size={16} className="mr-2 text-gray-600" />{m.id}</div>
                        <div className="flex space-x-1 ml-6">{m.tags.map(t => <span key={t} className={`px-1.5 py-0.5 rounded text-[10px] ${t==='128k'||t==='195k'||t==='200k'?'bg-blue-50 text-blue-600 border border-blue-100':t==='视觉'?'bg-emerald-50 text-emerald-600 border border-emerald-100':'bg-purple-50 text-purple-600 border border-purple-100'}`}>{t}</span>)}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap"><span className="text-blue-600 text-sm">{m.type}</span></td>
                      <td className="px-6 py-4 whitespace-nowrap"><button className={`relative inline-flex h-5 w-9 rounded-full ${m.enabled ? 'bg-blue-600' : 'bg-gray-200'}`}><span className={`inline-block h-3.5 w-3.5 mt-[3px] bg-white rounded-full ${m.enabled ? 'translate-x-[18px]' : 'translate-x-1'}`} /></button></td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400 space-x-3"><button className="hover:text-blue-600"><ExternalLink size={16}/></button><button onClick={() => setIsConfigDrawerOpen(true)} className="hover:text-blue-600"><Settings size={16}/></button><button className="hover:text-red-500"><Trash2 size={16}/></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* --- 视图：模型渠道 --- */}
        {activeTab === 'channel' && (
          <>
             <div className="px-6 py-4 border-b border-gray-100 flex justify-end">
               <button onClick={() => setIsChannelDrawerOpen(true)} className="px-4 py-1.5 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50 flex items-center shadow-sm bg-white">新增渠道</button>
             </div>
             <div className="flex-1 overflow-auto bg-white">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50/50 sticky top-0 z-10">
                  <tr><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">ID</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">渠道名</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">厂商</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">状态</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">优先级</th><th className="px-6 py-3 text-left text-xs font-medium text-gray-500">操作</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {channels.map(c => (
                    <tr key={c.id} className="hover:bg-blue-50/30">
                      <td className="px-6 py-4 text-sm text-gray-600">{c.id}</td><td className="px-6 py-4 text-sm text-gray-800">{c.name}</td><td className="px-6 py-4 text-sm text-gray-600 flex items-center"><Database size={14} className="mr-2 opacity-60"/> {c.provider}</td>
                      <td className="px-6 py-4"><span className="px-2 py-0.5 bg-green-50 text-green-600 border border-green-200 rounded text-xs">启用</span></td><td className="px-6 py-4 text-sm text-gray-600"><div className="border border-gray-200 rounded px-2 py-1 inline-flex w-16 justify-between">{c.priority} <div className="flex flex-col"><ChevronLeft size={10} className="rotate-90 cursor-pointer hover:text-blue-500"/><ChevronLeft size={10} className="-rotate-90 cursor-pointer hover:text-blue-500"/></div></div></td>
                      <td className="px-6 py-4 text-sm text-gray-400 space-x-3"><button onClick={() => setIsChannelDrawerOpen(true)} className="hover:text-blue-600"><Edit2 size={16}/></button><button className="hover:text-red-500"><Trash2 size={16}/></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* --- 抽屉：新增/编辑 模型配置 --- */}
        {isConfigDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end">
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setIsConfigDrawerOpen(false)}></div>
            <div className="relative w-[500px] bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
              <div className="px-6 py-4 border-b flex items-center justify-between"><h3 className="font-bold flex items-center text-gray-800"><Edit2 size={18} className="mr-2 text-blue-600"/>模型参数编辑</h3><button onClick={() => setIsConfigDrawerOpen(false)}><X size={20} className="text-gray-400 hover:text-gray-600"/></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">模型ID</span><span className="text-sm text-gray-500">gpt-4o-mini</span></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">模型提供商</span><select className="border border-gray-300 rounded px-3 py-1.5 text-sm w-48 outline-none focus:border-blue-500"><option>OpenAI</option></select></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">别名</span><input type="text" defaultValue="GPT-4o-mini" className="border border-gray-300 rounded px-3 py-1.5 text-sm w-48 outline-none focus:border-blue-500"/></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700"><span className="text-red-500">*</span>最大上下文</span><input type="number" defaultValue={128000} className="border border-gray-300 rounded px-3 py-1.5 text-sm w-48 outline-none focus:border-blue-500"/></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700"><span className="text-red-500">*</span>最大响应 tokens</span><input type="number" defaultValue={16000} className="border border-gray-300 rounded px-3 py-1.5 text-sm w-48 outline-none focus:border-blue-500"/></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">最大温度</span><input type="number" defaultValue={1.2} step={0.1} className="border border-gray-300 rounded px-3 py-1.5 text-sm w-48 outline-none focus:border-blue-500"/></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">支持工具调用</span><button className="relative inline-flex h-5 w-9 rounded-full bg-blue-600"><span className="inline-block h-3.5 w-3.5 mt-[3px] bg-white rounded-full translate-x-[18px]" /></button></div>
                 <div className="flex items-center justify-between"><span className="text-sm text-gray-700">支持图片识别</span><button className="relative inline-flex h-5 w-9 rounded-full bg-blue-600"><span className="inline-block h-3.5 w-3.5 mt-[3px] bg-white rounded-full translate-x-[18px]" /></button></div>
                 <div>
                    <span className="block text-sm text-gray-700 mb-2">默认系统提示词</span>
                    <textarea rows={4} className="w-full border border-gray-300 rounded-lg p-3 text-sm focus:outline-none focus:border-blue-500 bg-gray-50 hover:bg-white transition-colors" placeholder="此处输入该模型的默认 System Prompt..."></textarea>
                 </div>
              </div>
              <div className="px-6 py-4 border-t bg-gray-50 flex justify-end space-x-3"><button onClick={() => setIsConfigDrawerOpen(false)} className="px-4 py-2 border rounded-md text-sm hover:bg-white">取消</button><button className="px-6 py-2 bg-blue-600 text-white rounded-md text-sm shadow-sm">确认</button></div>
            </div>
          </div>
        )}

        {/* --- 抽屉：新增/编辑 模型渠道 --- */}
        {isChannelDrawerOpen && (
          <div className="absolute inset-0 z-50 flex justify-end">
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setIsChannelDrawerOpen(false)}></div>
            <div className="relative w-[600px] bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
              <div className="px-6 py-4 border-b flex items-center justify-between"><h3 className="font-bold flex items-center text-gray-800"><Settings size={18} className="mr-2 text-blue-600"/>渠道配置</h3><button onClick={() => setIsChannelDrawerOpen(false)}><X size={20} className="text-gray-400 hover:text-gray-600"/></button></div>
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                 <div><label className="block text-sm font-medium mb-1"><span className="text-red-500">*</span>渠道名</label><input type="text" defaultValue="HG-Oneapi中转" className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500" /></div>
                 <div><label className="block text-sm font-medium mb-1"><span className="text-red-500">*</span>厂商</label><select className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"><option>OpenAI</option><option>Anthropic</option><option>阿里云</option></select></div>
                 
                 <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                    <div className="flex justify-between items-center mb-3"><span className="text-sm font-medium"><span className="text-red-500">*</span>挂载模型 (14)</span><div className="space-x-2"><button className="px-3 py-1 bg-white border border-gray-300 rounded text-xs hover:bg-gray-100">新增模型</button><button className="px-3 py-1 bg-white border border-gray-300 rounded text-xs hover:bg-gray-100 text-red-500">清空模型</button></div></div>
                    <div className="flex flex-wrap gap-2 p-3 bg-white border border-gray-200 rounded-md max-h-40 overflow-y-auto">
                       {['gpt-4.1-mini', 'gemini-2.5-pro', 'gpt-5-nano', 'gpt-5-mini', 'gemini-2.5-flash', 'gpt-3.5-turbo'].map(tag => (
                         <div key={tag} className="flex items-center px-2 py-1 bg-gray-100 border border-gray-200 rounded text-xs text-gray-700"><span>{tag}</span><X size={12} className="ml-1 cursor-pointer hover:text-red-500"/></div>
                       ))}
                    </div>
                 </div>

                 <div><label className="block text-sm font-medium mb-1">代理地址 <span className="text-gray-400 font-normal ml-2">(默认: https://api.openai.com/v1)</span></label><input type="text" defaultValue="http://hg.71.gold:3000/v1" className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 font-mono" /></div>
                 <div><label className="block text-sm font-medium mb-1">API 密钥</label><input type="password" placeholder="请输入 API 密钥" className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:border-blue-500 font-mono" /></div>
              </div>
              <div className="px-6 py-4 border-t bg-gray-50 flex justify-end space-x-3"><button onClick={() => setIsChannelDrawerOpen(false)} className="px-4 py-2 border rounded-md text-sm hover:bg-white">取消</button><button className="px-6 py-2 bg-blue-600 text-white rounded-md text-sm shadow-sm">更新</button></div>
            </div>
          </div>
        )}
      </div>
    );
  };


  // ==========================================
  // 主布局渲染 (Main Layout)
  // ==========================================
  return (
    <div className="flex h-screen w-screen bg-gray-100 font-sans overflow-hidden relative">
      
      {/* 全局 Toast 通知 */}
      {toast.show && (
        <div className="absolute top-6 left-1/2 transform -translate-x-1/2 z-[100] flex items-center px-4 py-3 bg-gray-900 text-white text-sm rounded-lg shadow-2xl animate-in slide-in-from-top-4 fade-in duration-300">
           {toast.type === 'success' && <CheckCircle2 size={16} className="text-green-400 mr-2" />}
           {toast.message}
        </div>
      )}

      {/* 左侧菜单区 */}
      <div className="w-64 bg-[#1e3a5f] text-gray-300 flex flex-col shadow-xl z-20 transition-all duration-300 shrink-0">
        <div className="h-16 flex items-center justify-center bg-[#152a45] text-white text-xl font-bold tracking-wider border-b border-white/10 shrink-0">
          <Layers className="mr-3 text-blue-400" /><span>AI 统筹平台</span>
        </div>

        <div className="flex-1 overflow-y-auto py-4 px-3 space-y-1 scrollbar-hide">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4 mt-2 px-3">主菜单区</div>
          
          {menuItems.map((item) => {
            const hasChildren = !!item.children;
            const isGroupExpanded = expandedMenus.includes(item.id);
            const isSingleActive = !showSettings && !hasChildren && (activeMenu === item.id);

            return (
              <div key={item.id} className="mb-1">
                <button 
                  onClick={() => handleMenuClick(item)} 
                  className={`w-full flex items-center px-3 py-3 rounded-lg transition-colors duration-200 ${isSingleActive ? 'bg-blue-600/90 text-white shadow-md' : 'hover:bg-white/10 hover:text-white'}`}
                >
                  <span className={`${isSingleActive ? 'text-blue-200' : 'text-gray-400'}`}>{item.icon}</span>
                  <span className="ml-3 font-medium text-sm">{item.name}</span>
                  {hasChildren && (
                    <span className="ml-auto text-gray-500">
                      {isGroupExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  )}
                </button>
                
                {hasChildren && isGroupExpanded && (
                  <div className="mt-1 space-y-1 animate-in slide-in-from-top-1 fade-in duration-200">
                    {item.children.map(child => {
                      const hasSubChildren = !!child.children;
                      const isSubExpanded = expandedMenus.includes(child.id);
                      const isChildActive = !showSettings && !hasSubChildren && (activeMenu === child.id);
                      
                      return (
                        <div key={child.id}>
                          <button 
                            onClick={() => handleMenuClick(child)}
                            className={`w-full flex items-center pl-10 pr-3 py-2 rounded-lg transition-colors duration-200 text-sm group ${isChildActive ? 'text-white bg-white/5' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                          >
                            <div className={`w-1.5 h-1.5 rounded-full mr-3 transition-colors ${isChildActive ? 'bg-blue-400' : 'bg-gray-500 group-hover:bg-gray-300'}`}></div>
                            <span className={isChildActive ? 'font-medium' : ''}>{child.name}</span>
                            {hasSubChildren && (
                              <span className="ml-auto text-gray-500">
                                {isSubExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </span>
                            )}
                          </button>

                          {hasSubChildren && isSubExpanded && (
                            <div className="mt-1 space-y-1">
                              {child.children.map(subChild => {
                                const isSubChildActive = !showSettings && (activeMenu === subChild.id);
                                return (
                                  <button 
                                    key={subChild.id}
                                    onClick={() => handleMenuClick(subChild)}
                                    className={`w-full flex items-center pl-[60px] pr-3 py-2 rounded-lg transition-colors duration-200 text-sm ${isSubChildActive ? 'text-blue-300 bg-white/5 font-medium' : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'}`}
                                  >
                                    {subChild.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 右侧主体内容区 */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#f5f7fa]">
        
        {/* 顶部菜单栏 */}
        <header className="h-16 bg-[#333333] text-white flex items-center justify-between px-6 shadow-sm z-10 shrink-0">
          <div className="flex items-center"><MenuSquare className="text-gray-400 hover:text-white cursor-pointer mr-4 transition-colors" size={20} /><h1 className="text-lg font-semibold tracking-wide">{showSettings ? '全局设置' : findMenuName(activeMenu)}</h1></div>
          <div className="flex items-center space-x-5">
             <div className="relative cursor-pointer text-gray-300 hover:text-white transition-colors"><Bell size={20} /></div>
             <button onClick={() => { setShowSettings(true); setSettingsView('hub'); }} className={`transition-colors flex flex-col items-center justify-center p-2 rounded-full ${showSettings ? 'bg-gray-600 text-white' : 'text-gray-300 hover:text-white hover:bg-gray-700'}`} title="系统设置"><Settings size={20} /></button>
             <div className="flex items-center space-x-2 cursor-pointer border-l border-gray-600 pl-5"><div className="w-8 h-8 rounded-full bg-gray-200 text-gray-800 flex items-center justify-center"><User size={18} /></div><ChevronDown size={16} className="text-gray-400" /></div>
          </div>
        </header>

        {showSettings ? (
          <main className="flex-1 overflow-hidden relative">
             {settingsView === 'hub' ? <SettingsHub /> : <NotificationSettings />}
          </main>
        ) : (
          <>
            <div className="bg-white border-b border-gray-200 px-4 pt-2 pb-0 flex items-end space-x-1 shrink-0 overflow-x-auto scrollbar-hide">
              {tabs.map((tab) => (
                <div key={tab.id} onClick={() => handleTabClick(tab.id)} className={`group flex items-center px-4 py-2 border border-b-0 rounded-t-lg text-sm cursor-pointer transition-all ${tab.active ? 'bg-[#ffcdd2] text-red-900 border-[#ffcdd2] font-medium relative' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'}`}>
                  <LayoutTemplate size={14} className="mr-2 opacity-70" />{tab.name}
                  {tabs.length > 1 && <button onClick={(e) => handleCloseTab(e, tab.id)} className={`ml-3 rounded-full p-0.5 ${tab.active ? 'hover:bg-red-300/50' : 'hover:bg-gray-200'} opacity-0 group-hover:opacity-100 transition-opacity`}><X size={12}/></button>}
                  {tab.active && <div className="absolute -bottom-[1px] left-0 right-0 h-[2px] bg-[#ffcdd2] z-10"></div>}
                </div>
              ))}
            </div>

            <main className="flex-1 overflow-auto p-6 bg-[#f0e6e6]">
              {activeMenu === 'business' ? (
                <BusinessManagement />
              ) : activeMenu === 'app' ? (
                <AppManagement />
              ) : activeMenu === 'task' ? (
                <TaskManagement showToast={showToast} />
              ) : activeMenu === 'ai-text' ? (
                <AiTextManagement showToast={showToast} />
              ) : activeMenu === 'ai-img' ? (
                <AiImageManagement showToast={showToast} />
              ) : activeMenu === 'ai-audio' ? (
                <AiAudioManagement showToast={showToast} />
              ) : activeMenu === 'ai-video' ? (
                <AiVideoManagement showToast={showToast} />
              ) : activeMenu === 'ai-asset-preset' ? (
                <AiPresetManagement showToast={showToast} />
              ) : activeMenu === 'model' ? (
                <ModelManagement showToast={showToast} />
              ) : (
                <div className="bg-white rounded-xl shadow-sm border border-red-50/50 h-full w-full p-8 flex flex-col items-center justify-center text-gray-400">
                  <AppWindow size={48} className="mb-4 opacity-20" />
                  <p>常规业务区：{findMenuName(activeMenu)}</p>
                  <p className="text-sm mt-2 opacity-60">此模块正在开发中...</p>
                </div>
              )}
            </main>
          </>
        )}
      </div>
      <Toaster
        position="top-right"
        theme="dark"
        toastOptions={{
          style: {
            background: '#1e1e1e',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            color: '#fff',
          },
        }}
      />
    </div>
  );
}
