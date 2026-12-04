import { Loader2 } from 'lucide-react';

export default function SistemaLoading() {
  return (
    <div className="flex items-center justify-center py-20 text-gray-400">
      <Loader2 className="w-6 h-6 animate-spin" />
    </div>
  );
}
