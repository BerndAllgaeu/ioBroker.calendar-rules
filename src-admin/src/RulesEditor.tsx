import type React from 'react';
import { ConfigGeneric, type ConfigGenericProps, type ConfigGenericState } from '@iobroker/json-config';
import RulesApp from './RulesApp';
import type { RuleRow } from './model';

/**
 * Regel-Editor als Custom Component von JSON-Config (Reiter "Regeln" der Instanz-Einstellungen).
 * Der Dialog des Admins speichert zentral: Aenderungen gehen per `onChange` nach `native.rules`.
 */
export default class RulesEditor extends ConfigGeneric<ConfigGenericProps, ConfigGenericState> {
    /**
     * Der Editor haelt den Stand der Regeln selbst. Kommt vom Dialog ein Stand, den der Editor nicht selbst gemeldet
     * hat (z. B. "Zuruecksetzen"), wird er neu geladen. Gemeldete Staende kommen verzoegert zurueck, auch mehrere
     * kurz hintereinander: daher werden die letzten gemerkt, nicht nur der jeweils neueste.
     */
    private known: string[] = [];
    private reload = 0;

    componentDidUpdate(): void {
        // der Dialog kopiert die Daten: verglichen wird der Inhalt, nicht die Referenz
        const now = JSON.stringify(this.props.data?.rules ?? []);
        if (this.known.length && !this.known.includes(now)) {
            this.known = [now];
            this.reload++;
            this.forceUpdate();
        }
    }

    renderItem(): React.JSX.Element {
        const { socket, instance } = this.props.oContext;
        const rules = this.props.data?.rules as unknown;
        if (!this.known.length) {
            this.known = [JSON.stringify(rules ?? [])];
        }
        return (
            <RulesApp
                key={this.reload}
                socket={socket}
                instance={instance}
                rules={Array.isArray(rules) ? (rules as RuleRow[]) : []}
                onRules={out => {
                    this.known = [...this.known.slice(-49), JSON.stringify(out)];
                    this.onChange('rules', out).catch((e: unknown) => this.props.onError('rules', String(e)));
                }}
                onError={message => this.props.onError('rules', message)}
            />
        );
    }
}
