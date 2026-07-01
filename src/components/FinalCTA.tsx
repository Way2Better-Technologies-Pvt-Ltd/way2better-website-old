import { Sparkles } from 'lucide-react';
import { Section } from './Section';

export function FinalCTA() {
  return (
    <Section className="relative overflow-hidden py-20 md:py-32 bg-[#F4F9F6]">
      <div className="absolute inset-0 -z-10">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-primary-200/40 rounded-full blur-[120px]" />
      </div>

      <div className="max-w-4xl mx-auto text-center animate-fade-in relative z-10">
        <div className="mb-8 inline-flex items-center gap-2 px-6 py-2 rounded-full bg-white border border-[#16382D]/10 backdrop-blur-md shadow-sm">
          <Sparkles className="w-5 h-5 text-primary-500" />
          <span className="text-sm font-bold tracking-wide uppercase text-gradient-premium">Start Your Journey</span>
        </div>

        <h2 className="text-4xl sm:text-5xl md:text-7xl font-bold mb-8 text-[#0A1A14] leading-[1.1] tracking-tight">
          Ready for the <br className="hidden md:block"/>
          <span className="text-gradient-premium">Agentic AI Era?</span>
        </h2>

        <p className="text-xl md:text-2xl text-[#4A635B] mb-12 max-w-2xl mx-auto leading-relaxed font-medium">
          Join thousands of professionals who've already transformed their careers with Way2Better.
        </p>

        <div className="flex flex-col sm:flex-row gap-6 justify-center mb-16">
          <div className="group relative z-10 flex items-center justify-center gap-3 bg-[#16382D]/10 border border-[#16382D]/20 text-[#16382D] px-8 py-4 rounded-full font-bold text-lg select-none">
            Platform Under Final Testing
            <span className="bg-[#65a30d] text-white px-3 py-1 rounded-full text-xs font-bold">
              Launching Soon
            </span>
          </div>
          <a href="/pricing.html" className="flex items-center justify-center gap-2 px-8 py-4 rounded-full font-bold text-lg bg-white border border-[#16382D]/20 text-[#16382D] hover:bg-[#E6EFEA] transition-all shadow-sm">
            View Pricing
          </a>
        </div>
      </div>
    </Section>
  );
}
